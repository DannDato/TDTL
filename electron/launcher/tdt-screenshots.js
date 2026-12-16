import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, rename } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { installationProfiles } from '../../src/shared/installation-profiles.js';

const profiles = Object.keys(installationProfiles);
const imageName = /^(calidad|equilibrado|rendimiento)-(\d{13})-[a-f0-9-]{36}\.png$/;
const settleTime = 1500;

async function inspect(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function directoryExists(path) {
  const info = await inspect(path);
  if (!info) return false;
  if (!info.isDirectory()) throw new Error('La carpeta de capturas no es válida.');
  return true;
}

export function createScreenshotArchive(root, onChange = () => {}) {
  const archiveParent = join(dirname(root), 'capturas');
  const directory = join(archiveParent, basename(root));
  let queue = Promise.resolve();

  async function ensureArchive() {
    for (const path of [archiveParent, directory]) {
      await mkdir(path, { recursive: true });
      await directoryExists(path);
    }
    return directory;
  }

  async function scan(profile, immediate) {
    const instances = join(root, 'instances');
    if (!await directoryExists(root) || !await directoryExists(instances)) return;
    let moved = false;

    try {
      for (const key of profile ? [profile] : profiles) {
        const instance = join(instances, key);
        const source = join(instance, 'screenshots');
        if (!await directoryExists(instance) || !await directoryExists(source)) continue;

        for (const file of await readdir(source, { withFileTypes: true })) {
          if (!file.isFile() || !/\.png$/i.test(file.name)) continue;
          const path = join(source, file.name);
          const stat = await inspect(path);
          if (!stat?.isFile() || (!immediate && Date.now() - stat.mtimeMs < settleTime)) continue;
          const created = Math.max(0, Math.trunc(stat.mtimeMs)).toString().padStart(13, '0');
          const destination = join(await ensureArchive(), key + '-' + created + '-' + randomUUID() + '.png');
          try {
            await rename(path, destination);
            moved = true;
          } catch (error) {
            if (error.code === 'ENOENT') continue;
            if (!immediate && ['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) continue;
            throw error;
          }
        }
      }
    } finally {
      if (moved) onChange();
    }
  }

  function collect(profile, { immediate = false } = {}) {
    if (profile !== undefined && !Object.hasOwn(installationProfiles, profile)) throw new Error('Perfil inválido.');
    const next = queue.then(() => scan(profile, immediate));
    queue = next.catch(() => {});
    return next;
  }

  async function list() {
    if (!await directoryExists(archiveParent) || !await directoryExists(directory)) return [];
    const files = await readdir(directory, { withFileTypes: true });
    return files.flatMap(file => {
      const match = file.isFile() && imageName.exec(file.name);
      if (!match) return [];
      const [, profile, createdAt] = match;
      return [{ id: file.name, profile, createdAt: Number(createdAt) }];
    }).sort((a, b) => b.createdAt - a.createdAt);
  }

  async function resolveImage(id) {
    if (!imageName.test(id) || !await directoryExists(archiveParent) || !await directoryExists(directory)) return null;
    const path = join(directory, id);
    return (await inspect(path))?.isFile() ? path : null;
  }

  return { collect, list, resolveImage };
}
