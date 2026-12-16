import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';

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
