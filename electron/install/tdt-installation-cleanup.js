import { createHash } from 'node:crypto';
import { getVisualId, readCommonMods } from './tdt-common-mods.js';
import { lstat, readdir, realpath, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { installationProfiles } from '../../src/shared/installation-profiles.js';
import { resolveForge } from './tdt-forge.js';

const profiles = Object.keys(installationProfiles);
const manifestId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function entries(directory) {
  try {
    return await readdir(directory);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function getLocalInstallations(root, readJson) {
  const [files, instances, manifests] = await Promise.all([
    entries(root),
    entries(join(root, 'instances')),
    Promise.all(profiles.map(profile => readJson(join(root, profile + '.manifest.json')))),
  ]);
  const versions = profiles.flatMap((profile, index) => files.includes(profile + '.manifest.json') || instances.includes(profile)
    ? [{ profile, version: manifests[index]?.version ?? null }] : []);
  return { versions };
}

export async function removeLocalInstallations(root, profile, readJson) {
  const base = await realpath(root);

  async function remove(target, recursive = false) {
    try {
      const actual = await realpath(target);
      const expected = join(base, relative(root, target));
      if (!relative(base, actual) || relative(expected, actual) || (await lstat(target)).isSymbolicLink()) {
        throw new Error('La ruta de instalación no es válida.');
      }
      await rm(target, { recursive, force: true, maxRetries: 3, retryDelay: 100 });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  const instances = join(root, 'instances');
  const packages = join(root, 'packages');
  const runtime = join(root, 'runtime');
  await remove(join(instances, profile), true);

  const remaining = (await Promise.all(profiles
    .filter(selected => selected !== profile)
    .map(selected => readJson(join(root, selected + '.manifest.json'))))).filter(Boolean);
  if (!remaining.length) {
    await remove(packages, true);
    await remove(runtime, true);
    await remove(join(root, profile + '.manifest.json'));
    return;
  }

  const keep = new Set();
  for (const other of profiles.filter(selected => selected !== profile)) {
    keep.add(`.partial-${other}.zip`);
    keep.add(`.partial-${other}.zip.json`);
  }
  const java = new Set();
  let legacyForge = false;
  for (const manifest of remaining) {
    if (manifestId.test(manifest.manifestId)) {
      keep.add('modpack-' + getVisualId(manifest));
      if (typeof manifest.menu?.objectKey === 'string') keep.add('menu-' + createHash('sha256').update(manifest.menu.objectKey).digest('hex'));
      for (const mod of readCommonMods(manifest)) keep.add('common-mod-' + mod.id + '.jar');
      keep.add('game-' + manifest.manifestId.toLowerCase());
    }
    const forge = manifest.game && resolveForge(manifest.game);
    if (forge) {
      keep.add(`${forge.id}-java${forge.javaMajor}`);
      java.add(forge.javaMajor);
    } else if (Number.isInteger(manifest.game?.javaMajor)) {
      legacyForge = true;
      java.add(manifest.game.javaMajor);
    }
  }
  for (const entry of await entries(packages)) {
    if (!keep.has(entry) && !(legacyForge && /^\d[\d.]*-forge-/.test(entry))) {
      await remove(join(packages, entry), true);
    }
  }
  if (java.size) {
    const cached = await entries(runtime);
    const keepRuntime = new Set();
    for (const entry of cached) {
      const marker = /^java-(\d+)-(x64|aarch64)\.json$/.exec(entry);
      if (!marker || !java.has(Number(marker[1]))) continue;
      const { directory } = await readJson(join(runtime, entry)) ?? {};
      if (typeof directory === 'string' && new RegExp(`^java-${marker[1]}-${marker[2]}-[a-z0-9]{6}$`, 'i').test(directory)) {
        keepRuntime.add(entry);
        keepRuntime.add(directory);
      }
    }
    for (const entry of cached) {
      if (!keepRuntime.has(entry)) await remove(join(runtime, entry), true);
    }
  } else {
    await remove(runtime, true);
  }
  await remove(join(root, profile + '.manifest.json'));
}
