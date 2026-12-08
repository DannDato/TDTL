import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { launch } from '@xmcl/core';
import { prepareModpack } from './tdt-game-modpack.js';
import { prepareMinecraftResources } from './tdt-minecraft-resources.js';
import { registerMinecraftServer } from './tdt-minecraft-server.js';

const memoryTargets = { calidad: 6144, equilibrado: 4096, rendimiento: 3072 };

function gameProfile(username) {
  const name = String(username ?? '').replace(/[^a-z0-9_]/gi, '').slice(0, 16) || 'TDTPlayer';
  const id = createHash('md5').update(`OfflinePlayer:${name}`).digest();
  id[6] = (id[6] & 0x0f) | 0x30;
  id[8] = (id[8] & 0x3f) | 0x80;
  return { name, id: id.toString('hex') };
}

export async function startMinecraft({ root, ready, username, fetchPackage, onProgress, serverAddress }) {
  const { forge, java, profile, manifestId, resourcePath, packagePath } = ready;
  const gamePath = join(root, 'instances', profile);
  onProgress('Comprobando los mods…');
  await prepareModpack({ packagePath, gamePath, manifestId });
  try {
    await registerMinecraftServer(gamePath, serverAddress);
  } catch (error) {
    console.warn('No se pudo actualizar la lista de servidores de Minecraft:', error.message);
  }
  const version = await prepareMinecraftResources({
    resourcePath, forge, fetchPackage, signal: AbortSignal.timeout(15 * 60_000),
    onProgress: (done, total) => onProgress(`Preparando recursos de Minecraft… ${Math.floor(done / Math.max(total, 1) * 100)}%`),
  });

  onProgress('Abriendo Minecraft…');
  const env = { ...process.env, JAVA_HOME: dirname(dirname(java)) };
  for (const key of ['JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS', '_JAVA_OPTIONS', 'CLASSPATH']) delete env[key];
  const maxMemory = Math.min(memoryTargets[profile], Math.max(1536, Math.floor(totalmem() / 1024 ** 2 / 2)));
  const logPath = join(gamePath, 'logs', 'tdt-launch.log');
  await mkdir(dirname(logPath), { recursive: true });
  let spawned;
  const child = await launch({
    version, resourcePath, gamePath, javaPath: java,
    gameProfile: gameProfile(username), accessToken: '0', userType: 'legacy',
    features: { offlineIdentity: { clientid: '0', auth_xuid: '0' } },
    maxMemory, minMemory: 512, launcherName: 'TDTL',
    extraExecOption: { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    spawn(command, args, options) {
      const process = spawn(command, args, options);
      spawned = once(process, 'spawn');
      spawned.catch(() => {});
      return process;
    },
  });

  const log = createWriteStream(logPath);
  log.on('error', (error) => console.error('No se pudo escribir el registro de Minecraft:', error.message));
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  const closed = new Promise((resolve) => child.once('close', (code, signal) => {
    log.end();
    resolve({ code, signal });
  }));
  await spawned;
  return { closed, logPath };
}
