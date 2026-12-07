import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { once } from 'node:events';
import { lstat, mkdir, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import yauzl from 'yauzl';

const maxExtractedBytes = 32 * 1024 ** 3;
const maxEntries = 100_000;

export async function downloadFile(fetchPackage, url, file, artifact, signal, onProgress) {
  const response = await fetchPackage(url.href, { signal, redirect: artifact.allowRedirect ? 'follow' : 'error', cache: 'no-store' });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error(`La descarga respondió con HTTP ${response.status}.`);
  }
  let bytes = 0;
  const hash = artifact.checksum ? createHash(artifact.checksumAlgorithm ?? 'sha256') : null;
  const meter = new Transform({
    transform(chunk, _, callback) {
      bytes += chunk.length;
      if (bytes > artifact.sizeBytes) return callback(new Error('El archivo supera el tamaño publicado.'));
      hash?.update(chunk);
      onProgress(bytes);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(file, { flags: 'wx' }), { signal });
  if (bytes !== artifact.sizeBytes) throw new Error('El archivo no coincide con el tamaño publicado.');
  if (hash && hash.digest('hex') !== artifact.checksum.toLowerCase()) {
    throw new Error('La descarga no coincide con el archivo oficial publicado.');
  }
}

export async function movePackage(source, destination, signal) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      await rename(source, destination);
      return;
    } catch (error) {
      if (attempt === 6 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      await delay(50 * 2 ** attempt, undefined, { signal });
    }
  }
}

export function getSafeParts(name) {
  const parts = name.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[<>:"\\|?*\x00-\x1f\x7f]/.test(part) ||
    /[. ]$/.test(part) || /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(part))) {
    throw new Error('El paquete contiene un nombre de archivo inseguro.');
  }
  return parts;
}

export async function extractPackage(archive, target, signal) {
  const zip = await yauzl.openPromise(archive, { lazyEntries: true, autoClose: false, strictFileNames: true });
  const files = [];
  const seen = new Set();
  let size = 0;
  try {
    if (zip.entryCount > maxEntries) throw new Error('El paquete tiene demasiados archivos.');
    for await (const entry of zip.eachEntry()) {
      signal.throwIfAborted();
      const directory = entry.fileName.endsWith('/');
      const name = directory ? entry.fileName.slice(0, -1) : entry.fileName;
      const parts = getSafeParts(name);
      const key = name.toLowerCase();
      const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (seen.has(key) || (mode !== 0 && mode !== 0o100000 && mode !== 0o040000)) {
        throw new Error('El paquete contiene archivos duplicados o enlaces incompatibles.');
      }
      seen.add(key);
      const destination = join(target, ...parts);
      if (directory) {
        await mkdir(destination, { recursive: true });
        continue;
      }

      size += entry.uncompressedSize;
      if (size > maxExtractedBytes) throw new Error('El paquete supera el tamaño máximo de instalación.');
      await mkdir(dirname(destination), { recursive: true });
      await pipeline(await zip.openReadStreamPromise(entry), createWriteStream(destination, { flags: 'wx' }), { signal });
      files.push({ name, size: entry.uncompressedSize });
    }
  } finally {
    const closed = once(zip, 'close');
    zip.close();
    await closed;
  }
  if (!files.length) throw new Error('El paquete está vacío.');
  return files;
}

export async function hasPackageFiles(directory, files, signal) {
  if (!Array.isArray(files) || files.length === 0 || files.length > maxEntries) return false;
  for (const file of files) {
    signal.throwIfAborted();
    try {
      const entry = await lstat(join(directory, ...getSafeParts(file.name)));
      if (!entry.isFile() || entry.size !== file.size) return false;
    } catch (error) {
      if (error.code && error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      return false;
    }
  }
  return true;
}
