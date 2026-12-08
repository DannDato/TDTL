import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getSafeParts } from './tdt-package-files.js';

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

function modpackPath(parts) {
  if (includedDirectories.has(parts[0])) return parts;
  if (parts.length <= 2 && /\.jar$/i.test(parts.at(-1))) return ['mods', parts.at(-1)];
  return parts.slice(1);
}

export async function prepareModpack({ packagePath, gamePath, manifestId }) {
  const inventory = JSON.parse(await readFile(join(packagePath, 'files.json'), 'utf8'));
  const files = new Map();
  for (const file of inventory) {
    const source = getSafeParts(file.name);
    const relative = modpackPath(source);
    if (relative.length < 2 || !includedDirectories.has(relative[0])) continue;
    const name = relative.join('/');
    const key = name.toLowerCase();
    if (files.has(key)) throw new Error('El modpack contiene dos archivos para la misma ruta.');
    const path = join(packagePath, 'files', ...source);
    const jar = relative[0] === 'mods' && /\.jar$/i.test(name);
    files.set(key, { name, relative, path, jar, size: file.size });
  }
  if (!files.size) throw new Error('El ZIP no contiene mods ni carpetas de configuración reconocidas.');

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
  const sameInstall = previous?.manifestId === manifestId && previousFiles.size === files.size &&
    nextFiles.every(name => previousFiles.has(name));
  const targets = [];
  for (const file of files.values()) {
    const destination = await place(gamePath, file.relative);
    const current = await inspect(destination);
    if (current && !current.isFile()) throw new Error('La instancia contiene un enlace o archivo incompatible.');
    if (current && !normalizedPrevious.has(file.name.toLowerCase())) {
      throw new Error(`El modpack entraría en conflicto con el archivo local ${file.name}.`);
    }
    if (sameInstall && current && (!file.jar || current.size === file.size)) continue;
    targets.push({ file, destination });
  }
  if (!sameInstall) {
    const managed = [...new Set([...previousFiles, ...nextFiles])];
    await publishFile(marker, (temporary) => writeFile(temporary, JSON.stringify({ files: managed }), { flag: 'wx' }));
  }
  for (const { file, destination } of targets) {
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
    await publishFile(marker, (temporary) => writeFile(temporary, JSON.stringify({ manifestId, files: nextFiles }), { flag: 'wx' }));
  }
}
