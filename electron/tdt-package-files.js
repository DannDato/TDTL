import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { once } from 'node:events';
import { lstat, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';

export const maxExtractedBytes = 32 * 1024 ** 3;
export const maxEntries = 100_000;

export async function fileCrc32(file, signal) {
  let checksum = 0;
  for await (const chunk of createReadStream(file, { signal })) checksum = crc32(chunk, checksum);
  return checksum;
}

export async function downloadFile(fetchPackage, url, file, artifact, signal, onProgress) {
  const response = await fetchPackage(url.href, { signal, redirect: artifact.allowRedirect ? 'follow' : 'error', cache: 'no-store' });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error(`La descarga respondió con HTTP ${response.status}.`);
  }
  await writeDownload(response, file, artifact, signal, onProgress);
}

export async function writeDownload(response, file, artifact, signal, onProgress, offset = 0) {
  let bytes = offset;
  const hash = artifact.checksum ? createHash(artifact.checksumAlgorithm ?? 'sha256') : null;
  const meter = new Transform({
    transform(chunk, _, callback) {
      bytes += chunk.length;
      if (bytes > artifact.sizeBytes) {
        return callback(Object.assign(new Error(`La descarga supera los ${artifact.sizeBytes} bytes indicados en el manifiesto.`), {
          code: 'DOWNLOAD_TOO_LARGE',
        }));
      }
      hash?.update(chunk);
      onProgress(bytes);
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(file, { flags: offset ? 'r+' : 'wx', start: offset }), { signal });
  if (bytes !== artifact.sizeBytes) {
    throw new Error(`Se descargaron ${bytes} bytes. El manifiesto indica ${artifact.sizeBytes}.`);
  }
  if (hash && hash.digest('hex') !== artifact.checksum.toLowerCase()) {
    throw new Error('La descarga no coincide con el archivo oficial publicado.');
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

export async function extractPackage(archive, target, signal, { allowEmpty = false, verifyCrc = false, maxBytes = maxExtractedBytes } = {}) {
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
      if (size > maxBytes) throw new Error('El paquete supera el tamaño máximo de instalación.');
      await mkdir(dirname(destination), { recursive: true });
      const input = await zip.openReadStreamPromise(entry);
      const output = createWriteStream(destination, { flags: 'wx' });
      if (verifyCrc) {
        let checksum = 0;
        const verify = new Transform({
          transform(chunk, _, callback) {
            checksum = crc32(chunk, checksum);
            callback(null, chunk);
          },
          flush(callback) {
            callback(checksum === entry.crc32 ? undefined : new Error(`El ZIP contiene un archivo dañado: ${name}.`));
          },
        });
        await pipeline(input, verify, output, { signal });
      } else {
        await pipeline(input, output, { signal });
      }
      files.push({ name, size: entry.uncompressedSize, ...(verifyCrc ? { crc32: entry.crc32 } : {}) });
    }
  } finally {
    const closed = once(zip, 'close');
    zip.close();
    await closed;
  }
  if (!files.length) {
    if (!allowEmpty) throw new Error('El paquete está vacío.');
    signal.throwIfAborted();
    await mkdir(target, { recursive: true });
  }
  return files;
}

export async function hasPackageFiles(directory, files, signal, { allowEmpty = false, verifyChecksum = false } = {}) {
  if (!Array.isArray(files) || files.length > maxEntries) return false;
  try {
    if (files.length === 0) {
      signal.throwIfAborted();
      return allowEmpty && (await lstat(directory)).isDirectory();
    }
    for (const file of files) {
      signal.throwIfAborted();
      const path = join(directory, ...getSafeParts(file.name));
      const entry = await lstat(path);
      if (!entry.isFile() || entry.size !== file.size) return false;
      if (verifyChecksum && Number.isInteger(file.crc32) && await fileCrc32(path, signal) !== file.crc32) return false;
    }
  } catch (error) {
    if (error.code && error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    return false;
  }
  return true;
}
