import { randomUUID } from 'node:crypto';
import { lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { read, write } from 'nbtify';

const name = 'TierraDeTodos';
const maxListSize = 8 * 1024 * 1024;
const decompress = promisify(gunzip);

async function readLocal(path, maxSize) {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > maxSize) throw new Error('El archivo local de servidores no es válido.');
    return await readFile(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function replaceFile(path, data) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, data, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function registerMinecraftServer(gamePath, address, { removeManaged = false } = {}) {
  if (!address && !removeManaged) return;
  const path = join(gamePath, 'servers.dat');
  const marker = join(gamePath, '.tdt-server.json');
  const [savedList, savedMarker] = await Promise.all([readLocal(path, maxListSize), readLocal(marker, 2048)]);
  const compressed = savedList?.[0] === 0x1f && savedList?.[1] === 0x8b;
  const list = savedList
    ? await read(compressed ? await decompress(savedList, { maxOutputLength: maxListSize }) : savedList, {
      endian: 'big', rootName: true, compression: null, bedrockLevel: false,
    })
    : null;
  const data = list?.data ?? { servers: [] };
  if (!Array.isArray(data.servers)) throw new Error('La lista de servidores de Minecraft no es válida.');

  let tracked = {};
  try {
    if (savedMarker) tracked = JSON.parse(savedMarker.toString('utf8')) ?? {};
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const servers = data.servers;
  const visible = entry => entry && typeof entry.ip === 'string' && !Number(entry.hidden);
  const managed = servers.find(entry =>
    visible(entry) && entry.name === name && (entry.ip === tracked.address || entry.ip === tracked.previousAddress));
  if (removeManaged) {
    if (!managed) return;
    servers.splice(servers.indexOf(managed), 1);
  } else if (managed?.ip === address) return;

  const existing = !removeManaged && servers.some(entry => visible(entry) && entry.ip.toLowerCase() === address.toLowerCase());
  if (existing && !managed) return;
  if (existing) {
    servers.splice(servers.indexOf(managed), 1);
  } else if (!removeManaged) {
    await replaceFile(marker, JSON.stringify({ address, previousAddress: managed?.ip }));
    if (managed) {
      managed.ip = address;
      delete managed.icon;
      delete managed.acceptTextures;
    } else {
      servers.unshift({ name, ip: address });
    }
  }
  const output = await write(list ?? data, { compression: compressed ? 'gzip' : null });
  if (output.length > maxListSize) throw new Error('La lista de servidores de Minecraft excede el tamaño permitido.');
  await replaceFile(path, output);
  if (existing || removeManaged) await rm(marker, { force: true });
}
