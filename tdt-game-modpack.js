import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import yauzl from 'yauzl';
import { getSafeParts } from './tdt-package-files.js';

const includedDirectories = new Set(['mods', 'config', 'defaultconfigs', 'resourcepacks', 'shaderpacks', 'kubejs', 'scripts']);
const releaseVersion = /^\d+(?:\.\d+){0,2}$/;

function compareVersions(left, right) {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

export function allowsMinecraft(range, current) {
  if (typeof range !== 'string' || !releaseVersion.test(current)) return true;
  const exact = /^\[\s*(\d+(?:\.\d+){0,2})\s*\]$/.exec(range.trim());
  if (exact) return compareVersions(current, exact[1]) === 0;
  const interval = /^([[(])\s*(\d+(?:\.\d+){0,2})?\s*,\s*(\d+(?:\.\d+){0,2})?\s*([\])])$/.exec(range.trim());
  if (!interval) return true; // Forge interpreta las expresiones más complejas al arrancar.
  const [, lowerBound, lower, upper, upperBound] = interval;
  const min = lower && compareVersions(current, lower);
  const max = upper && compareVersions(current, upper);
  return (!lower || min > 0 || (min === 0 && lowerBound === '[')) &&
    (!upper || max < 0 || (max === 0 && upperBound === ']'));
}

async function readMinecraftRanges(path) {
  const zip = await yauzl.openPromise(path, { lazyEntries: true, autoClose: false });
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'META-INF/mods.toml') continue;
      if (entry.uncompressedSize > 512 * 1024) break;
      const chunks = [];
      for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk);
      let metadata;
      try {
        metadata = parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return [];
      }
      return Object.values(metadata.dependencies ?? {}).filter(Array.isArray).flat()
        .filter(dependency => dependency.modId === 'minecraft' && dependency.side !== 'SERVER')
        .map(dependency => dependency.versionRange);
    }
    return [];
  } finally {
    const closed = once(zip, 'close');
    zip.close();
    await closed;
  }
}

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

export async function prepareModpack({ packagePath, gamePath, manifestId, minecraft }) {
  const inventory = JSON.parse(await readFile(join(packagePath, 'files.json'), 'utf8'));
  const files = new Map();
  const incompatible = [];
  for (const file of inventory) {
    const source = getSafeParts(file.name);
    const relative = includedDirectories.has(source[0]) ? source : source.slice(1);
    if (relative.length < 2 || !includedDirectories.has(relative[0])) continue;
    const name = relative.join('/');
    const key = name.toLowerCase();
    if (files.has(key)) throw new Error('El modpack contiene dos archivos para la misma ruta.');
    const path = join(packagePath, 'files', ...source);
    const jar = relative[0] === 'mods' && /\.jar$/i.test(name);
    if (jar) {
      let ranges;
      try {
        ranges = await readMinecraftRanges(path);
      } catch (error) {
        throw new Error(`No se pudo leer el mod ${relative.at(-1)}. Vuelve a instalar el modpack.`, { cause: error });
      }
      const incompatibleRange = ranges.find(range => !allowsMinecraft(range, minecraft));
      if (incompatibleRange) incompatible.push(`${relative.at(-1)} requiere ${incompatibleRange}`);
    }
    files.set(key, { name, relative, path, jar, size: file.size });
  }
  if (incompatible.length) {
    const detail = incompatible.slice(0, 3).join(' · ');
    const remaining = incompatible.length - Math.min(incompatible.length, 3);
    throw new Error(`El modpack no es compatible con Minecraft ${minecraft}. ${detail}${remaining ? ` · ${remaining} más` : ''}.`);
  }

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
  const targets = [];
  for (const file of files.values()) {
    const destination = await place(gamePath, file.relative);
    const current = await inspect(destination);
    if (current && !current.isFile()) throw new Error('La instancia contiene un enlace o archivo incompatible.');
    if (current && !previousFiles.has(file.name)) {
      throw new Error(`El modpack entraría en conflicto con el archivo local ${file.name}.`);
    }
    if (previous?.manifestId === manifestId && current && (!file.jar || current.size === file.size)) continue;
    targets.push({ file, destination });
  }
  const nextFiles = [...files.values()].map(file => file.name);
  if (previous?.manifestId !== manifestId) {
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
  if (previous?.manifestId !== manifestId) {
    await publishFile(marker, (temporary) => writeFile(temporary, JSON.stringify({ manifestId, files: nextFiles }), { flag: 'wx' }));
  }
}
