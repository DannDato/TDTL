import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultLauncherPreferences, gameKeySets, gameLanguages } from '../../src/shared/launcher-preferences.js';
import { fileCrc32, getSafeParts } from '../install/tdt-package-files.js';

const includedDirectories = new Set(['mods', 'config', 'defaultconfigs', 'resourcepacks', 'shaderpacks', 'kubejs', 'scripts']);

async function inspect(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function place(root, parts) {
  let directory = root;
  for (const part of parts.slice(0, -1)) {
    directory = join(directory, part);
    const stat = await inspect(directory);
    if (stat && !stat.isDirectory()) throw new Error('La instancia contiene una carpeta de mods o configuración inválida.');
    if (!stat) await mkdir(directory);
  }
  return join(directory, parts.at(-1));
}

async function publishFile(target, write) {
  const temporary = `${target}.tdt-${randomUUID()}.tmp`;
  try {
    await write(temporary);
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function setMinecraftLaunchOptions(gamePath, { fullscreen, width, height }, preferences = defaultLauncherPreferences) {
  const target = join(gamePath, 'options.txt');
  const stat = await inspect(target);

  if (stat && !stat.isFile()) throw new Error('El archivo de opciones de Minecraft no es válido.');

  const current = stat ? await readFile(target, 'utf8') : '';
  const newline = current.includes('\r\n') ? '\r\n' : '\n';
  
  const keySet = gameKeySets[preferences.keySet] ?? gameKeySets[defaultLauncherPreferences.keySet];
  const language = Object.hasOwn(gameLanguages, preferences.language) ? preferences.language : defaultLauncherPreferences.language;
  const musicVolume = Number.isInteger(preferences.musicVolume) && preferences.musicVolume >= 0 && preferences.musicVolume <= 100
    ? preferences.musicVolume : defaultLauncherPreferences.musicVolume;
  const settings = {
    skipMultiplayerWarning: true,
    fullscreen,
    overrideWidth: width,
    overrideHeight: height,
    lang: language,
    soundCategory_music: musicVolume / 100,
    "key_key.sprint": "key.keyboard.left." + keySet.sprint,
    "key_key.sneak": "key.keyboard.left." + keySet.sneak,
  };
  const defaults = { guiScale: 2 };

  let updated = current;
  for (const [name, value] of Object.entries({ ...settings, ...defaults })) {
    const setting = `${name}:${value}`;
    const key = new RegExp(`^${name.replaceAll(".", "\\.")}:[^\\r\\n]*`, 'gm');
    updated = key.test(updated)
      ? (Object.hasOwn(defaults, name) ? updated : updated.replace(key, setting))
      : updated + (updated && !updated.endsWith('\n') ? newline : '') + setting + newline;
  }
  if (updated !== current) {
    await publishFile(target, temporary => writeFile(temporary, updated, { flag: 'wx' }));
  }
}

function modpackPath(parts) {
  if (includedDirectories.has(parts[0])) return parts;
  if (parts.length <= 2 && /\.jar$/i.test(parts.at(-1))) return ['mods', parts.at(-1)];
  return parts.slice(1);
}

export function visualMod(entry) {
  const original = getSafeParts(entry.name);
  const relative = modpackPath(original);
  if (relative.length < 2 || relative[0] !== 'mods' || !/\.jar$/i.test(relative.at(-1))) return null;
  return { fileName: relative.slice(1).join('/'), sizeBytes: entry.size, crc32: entry.crc32 };
}

export async function prepareModpack({ packagePath, gamePath, manifestId, visualId = manifestId, sharedMods = [], replacesMod, verifyMods = false, signal }) {
  const inventory = JSON.parse(await readFile(join(packagePath, 'files.json'), 'utf8'));
  const files = new Map();
  let recognized = false;
  for (const file of inventory) {
    const source = getSafeParts(file.name);
    const relative = modpackPath(source);
    if (relative.length < 2 || !includedDirectories.has(relative[0])) continue;
    recognized = true;
    if (relative[0] === 'config' && relative[1]?.toLowerCase() === 'fancymenu') continue;
    const name = relative.join('/');
    const key = name.toLowerCase();
    if (files.has(key)) throw new Error('El modpack contiene dos archivos para la misma ruta.');
    const path = join(packagePath, 'files', ...source);
    const jar = relative[0] === 'mods' && /\.jar$/i.test(name);
    if (jar && replacesMod && await replacesMod(path)) continue;
    files.set(key, { name, relative, path, jar, size: file.size });
  }
  for (const file of sharedMods) {
    const key = file.name.toLowerCase();
    if (files.has(key)) {
      throw new Error('El mod común ' + file.name + ' ya forma parte del ZIP visual o del launcher.');
    }
    files.set(key, { ...file, relative: getSafeParts(file.name), jar: true });
  }

  if (inventory.length && !recognized && !files.size) throw new Error('El ZIP no contiene mods ni carpetas de configuración reconocidas.');

  await mkdir(gamePath, { recursive: true });
  if (!(await lstat(gamePath)).isDirectory()) throw new Error('La carpeta de la instancia no es válida.');
  const marker = join(gamePath, '.tdt-modpack.json');
  let previous;
  try {
    previous = JSON.parse(await readFile(marker, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  const previousFiles = new Set(Array.isArray(previous?.files) ? previous.files : []);
  const normalizedPrevious = new Set([...previousFiles].filter(name => typeof name === 'string').map(name => name.toLowerCase()));
  const nextFiles = [...files.values()].map(file => file.name);
  const sameVisual = (previous?.visualId ?? previous?.manifestId) === visualId;
  const sameInstall = sameVisual && previous?.manifestId === manifestId && previousFiles.size === files.size &&
    nextFiles.every(name => previousFiles.has(name));
  const commonIds = Object.fromEntries(sharedMods.map(file => [file.name, file.id]));
  const targets = [];
  for (const file of files.values()) {
    signal?.throwIfAborted();
    const destination = await place(gamePath, file.relative);
    const current = await inspect(destination);
    if (current && !current.isFile()) throw new Error('La instancia contiene un enlace o archivo incompatible.');
    if (current && !normalizedPrevious.has(file.name.toLowerCase())) {
      throw new Error(`El modpack entraría en conflicto con el archivo local ${file.name}.`);
    }
    const sameSource = sameVisual && normalizedPrevious.has(file.name.toLowerCase()) &&
      (previous?.commonIds?.[file.name] ?? null) === (file.id ?? null);
    if (sameSource && current) {
      if (!file.jar) continue;
      if (current.size === file.size && (!verifyMods || await fileCrc32(destination, signal) === await fileCrc32(file.path, signal))) continue;
    }
    targets.push({ file, destination });
  }
  if (!sameInstall) {
    const managed = [...new Set([...previousFiles, ...nextFiles])];
    await publishFile(marker, (temporary) => writeFile(temporary, JSON.stringify({ files: managed }), { flag: 'wx' }));
  }
  for (const { file, destination } of targets) {
    signal?.throwIfAborted();
    await publishFile(destination, (temporary) => copyFile(file.path, temporary));
  }
  for (const previousFile of previousFiles) {
    if (typeof previousFile !== 'string' || files.has(previousFile.toLowerCase())) continue;
    const parts = getSafeParts(previousFile);
    if (parts.length < 2 || !includedDirectories.has(parts[0])) continue;
    const target = await place(gamePath, parts);
    if ((await inspect(target))?.isFile()) await rm(target);
  }
  if (!sameInstall) {
    await publishFile(marker, (temporary) => writeFile(temporary, JSON.stringify({ manifestId, visualId, commonIds, files: nextFiles }), { flag: 'wx' }));
  }
  return targets.length;
}
