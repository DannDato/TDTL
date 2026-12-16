import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { getSafeParts } from './tdt-package-files.js';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function getVisualId(manifest) {
  const id = manifest.visualId ?? manifest.manifestId;
  if (typeof id !== 'string' || !uuid.test(id)) throw new Error('El identificador del ZIP visual no es válido.');
  return id.toLowerCase();
}

export function readCommonMods(manifest) {
  if (manifest.commonMods === undefined && manifest.visualId === undefined) return [];
  if (!Array.isArray(manifest.commonMods) || manifest.commonMods.length > 1000 || !uuid.test(manifest.visualId ?? '')) {
    throw new Error('La lista de mods comunes del manifiesto no es válida.');
  }
  const ids = new Set();
  const names = new Set();
  return manifest.commonMods.map(mod => {
    const { id, fileName, sizeBytes } = mod ?? {};
    if (typeof id !== 'string' || !uuid.test(id) || typeof fileName !== 'string' ||
        !/\.jar$/i.test(fileName) || fileName.length > 255 || getSafeParts(fileName).length !== 1 ||
        !Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
      throw new Error('El manifiesto contiene un mod común inválido.');
    }
    const normalizedId = id.toLowerCase();
    const normalizedName = fileName.toLowerCase();
    if (ids.has(normalizedId) || names.has(normalizedName)) throw new Error('Hay mods comunes duplicados.');
    ids.add(normalizedId);
    names.add(normalizedName);
    return { id: normalizedId, fileName, sizeBytes };
  });
}

export function cachedCommonMod(packages, mod) {
  return join(packages, 'common-mod-' + mod.id + '.jar');
}

export async function missingCommonMods(packages, manifest, signal) {
  const mods = readCommonMods(manifest);
  const entries = await Promise.all(mods.map(async mod => {
    const destination = cachedCommonMod(packages, mod);
    const file = await lstat(destination).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    signal.throwIfAborted();
    if (file?.isFile() && file.size === mod.sizeBytes) return null;
    return { ...mod, kind: 'commonMod', destination };
  }));
  return entries.filter(Boolean);
}
