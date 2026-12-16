import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MinecraftFolder, Version } from '@xmcl/core';
import { downloadFile } from './tdt-file-download.js';
import { getSafeParts } from '../install/tdt-package-files.js';

const trustedHosts = new Set([
  'piston-meta.mojang.com', 'piston-data.mojang.com', 'launchermeta.mojang.com', 'launcher.mojang.com',
  'libraries.minecraft.net', 'resources.download.minecraft.net', 'maven.minecraftforge.net', 'repo.maven.apache.org',
]);
const sha1Pattern = /^[a-f0-9]{40}$/i;

function trustedUrl(address) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || !trustedHosts.has(url.hostname) || url.username || url.password || url.port) {
    throw new Error('Minecraft indicó una fuente de descarga no permitida.');
  }
  return url;
}

async function existingSize(file) {
  try {
    const info = await lstat(file);
    if (!info.isFile()) throw new Error('La instalación de Minecraft contiene un archivo no válido.');
    return info.size;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return -1;
  }
}

async function getJson(url, fetchPackage, signal) {
  const response = await fetchPackage(trustedUrl(url).href, {
    redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!response.ok) throw new Error(`Minecraft respondió con HTTP ${response.status} al consultar sus recursos.`);
  return response.json();
}

async function ensureFile(file, descriptor, fetchPackage, signal) {
  const present = await existingSize(file);
  const size = descriptor?.size;
  const checksum = descriptor?.sha1;
  const hasSize = Number.isSafeInteger(size) && size >= 0;
  if (hasSize ? present === size : present > 0) return;
  if (!descriptor?.url || !sha1Pattern.test(checksum ?? '') || !hasSize) {
    throw new Error('Falta una dependencia que el instalador de Forge debía preparar.');
  }

  const url = trustedUrl(descriptor.url);
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await downloadFile(fetchPackage, url, temporary, { sizeBytes: size, checksum, checksumAlgorithm: 'sha1' },
      AbortSignal.any([signal, AbortSignal.timeout(180_000)]), () => {});
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function prepareMinecraftResources({ resourcePath, forge, fetchPackage, signal, onProgress }) {
  const folder = new MinecraftFolder(resourcePath);
  const versionFile = folder.getVersionJson(forge.minecraft);
  if (await existingSize(versionFile) <= 0) {
    const manifest = await getJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json', fetchPackage, signal);
    const release = manifest.versions.find(version => version.id === forge.minecraft);
    if (!release || !sha1Pattern.test(release.sha1 ?? '')) throw new Error('No se encontró esa versión de Minecraft.');
    const response = await fetchPackage(trustedUrl(release.url).href, {
      redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    if (!response.ok) throw new Error('No se pudo obtener el perfil base de Minecraft.');
    const contents = Buffer.from(await response.arrayBuffer());
    if (createHash('sha1').update(contents).digest('hex') !== release.sha1.toLowerCase()) {
      throw new Error('El perfil de Minecraft no coincide con su manifiesto oficial.');
    }
    await mkdir(dirname(versionFile), { recursive: true });
    const temporary = `${versionFile}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, contents, { flag: 'wx' });
      await rename(temporary, versionFile);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  const version = await Version.parse(folder, forge.id);
  const indexId = version.assets;
  if (!/^[a-z0-9_.-]+$/i.test(indexId ?? '') || indexId === '.' || indexId === '..') {
    throw new Error('Forge no indica un índice de recursos válido.');
  }
  const indexPath = folder.getAssetsIndex(indexId);
  await ensureFile(indexPath, version.assetIndex, fetchPackage, signal);
  const { objects } = JSON.parse(await readFile(indexPath, 'utf8'));
  const downloads = new Map();
  const add = (path, descriptor) => downloads.set(path, descriptor);
  for (const { download } of version.libraries) {
    const path = getSafeParts(download.path).join('/');
    add(folder.getLibraryByPath(path), download);
  }
  add(folder.getVersionJar(forge.minecraft), version.downloads.client);
  const logging = version.logging?.client?.file;
  if (logging) add(folder.getLogConfig(getSafeParts(logging.id).join('/')), logging);
  for (const { hash, size } of Object.values(objects)) {
    if (!sha1Pattern.test(hash)) throw new Error('Hay un recurso de Minecraft con un identificador inválido.');
    add(folder.getAsset(hash), { url: `https://resources.download.minecraft.net/${hash.slice(0, 2)}/${hash}`, sha1: hash, size });
  }

  const tasks = [...downloads].reverse();
  const cancellation = new AbortController();
  const downloadSignal = AbortSignal.any([signal, cancellation.signal]);
  let completed = 0;
  let lastUpdate = 0;
  let failure;
  onProgress(0, tasks.length);
  const worker = async () => {
    try {
      for (let task = tasks.pop(); task; task = tasks.pop()) {
        downloadSignal.throwIfAborted();
        await ensureFile(task[0], task[1], fetchPackage, downloadSignal);
        completed++;
        if (Date.now() - lastUpdate >= 150 || completed === downloads.size) {
          lastUpdate = Date.now();
          onProgress(completed, downloads.size);
        }
      }
    } catch (error) {
      failure ??= error;
      cancellation.abort();
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  if (failure) throw failure;
  return version;
}
