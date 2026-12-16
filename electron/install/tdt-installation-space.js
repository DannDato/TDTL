import { statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import yauzl from 'yauzl';
import { visualMod } from '../game/tdt-game-modpack.js';
import { maxExtractedBytes, maxEntries } from './tdt-package-files.js';

export const diskHeadroom = 128 * 1024 ** 2;
export const javaDiskReserve = 512 * 1024 ** 2;
export const forgeDiskReserve = 3 * 1024 ** 3;
const blockBytes = 1024 ** 2;
const maxBlocks = 24;

export async function installationDisk(path) {
  for (;;) {
    try {
      const stat = await statfs(path, { bigint: true });
      if (stat.bsize <= 0n || stat.bavail < 0n) throw new Error('No se pudo leer el espacio del disco.');
      return { free: Number(stat.bsize * stat.bavail), allocation: Math.max(4096, Number(stat.bsize)) };
    } catch (error) {
      const parent = dirname(path);
      if (error.code !== 'ENOENT' || parent === path) throw error;
      path = parent;
    }
  }
}

export async function inspectZipSpace(fetchPackage, url, size, allocation, signal, { includeMods = false } = {}) {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  const blocks = new Map();
  let etag = null;
  async function fetchBlock(index) {
    const start = index * blockBytes;
    const end = Math.min(size, start + blockBytes);
    const headers = { Range: `bytes=${start}-${end - 1}` };
    if (etag) headers['If-Range'] = etag;
    const response = await fetchPackage(url.href, { signal: requestSignal, cache: 'no-store', redirect: 'error', headers });
    const receivedTag = response.headers.get('etag');
    const encoding = response.headers.get('content-encoding');
    if (response.status !== 206 || !response.body || (etag && receivedTag !== etag) ||
        (encoding && encoding !== 'identity') ||
        response.headers.get('content-range') !== `bytes ${start}-${end - 1}/${size}`) {
      await response.body?.cancel();
      throw new Error('No se pudo leer el índice ZIP del modpack.');
    }
    if (!etag && /^"[^"]+"$/.test(receivedTag)) etag = receivedTag;
    const buffer = Buffer.allocUnsafe(end - start);
    let offset = 0;
    for await (const chunk of response.body) {
      if (offset + chunk.length > buffer.length) throw new Error('El índice ZIP supera el tamaño esperado.');
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
    if (offset !== buffer.length) throw new Error('El índice ZIP está incompleto.');
    return buffer;
  }

  const reader = new class extends yauzl.RandomAccessReader {
    _readStreamForRange(start, end) {
      return Readable.from((async function* () {
        for (let position = start; position < end;) {
          requestSignal.throwIfAborted();
          const index = Math.floor(position / blockBytes);
          if (!blocks.has(index)) {
            if (blocks.size >= maxBlocks) throw new Error('El índice ZIP es demasiado grande.');
            blocks.set(index, fetchBlock(index));
          }
          const block = await blocks.get(index);
          const offset = position % blockBytes;
          const length = Math.min(block.length - offset, end - position);
          if (length <= 0) throw new Error('El índice ZIP está fuera del archivo.');
          position += length;
          yield block.subarray(offset, offset + length);
        }
      })());
    }
  }();

  const zip = await yauzl.fromRandomAccessReaderPromise(reader, size, { autoClose: false, strictFileNames: true });
  const mods = [];
  let expanded = 0;
  let onDisk = 0;
  try {
    if (zip.entryCount > maxEntries) throw new Error('El modpack tiene demasiados archivos.');
    for await (const entry of zip.eachEntry()) {
      requestSignal.throwIfAborted();
      if (includeMods && !entry.fileName.endsWith('/')) {
        const mod = visualMod({ name: entry.fileName, size: entry.uncompressedSize, crc32: entry.crc32 });
        if (mod) mods.push(mod);
      }
      expanded += entry.uncompressedSize;
      if (expanded > maxExtractedBytes) throw new Error('El modpack supera el tamaño máximo de instalación.');
      onDisk += allocation * Math.max(1, Math.ceil(entry.uncompressedSize / allocation));
    }
    return { onDisk, etag, mods };
  } finally {
    zip.close();
  }
}
