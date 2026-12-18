import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { totalmem } from 'node:os';
import { dirname, join } from 'node:path';
import { launch } from '@xmcl/core';
import { cachedCommonMod } from '../install/tdt-common-mods.js';
import { prepareModpack, setMinecraftLaunchOptions } from './tdt-game-modpack.js';
import { prepareMinecraftResources } from '../downloads/tdt-minecraft-resources.js';
import { registerMinecraftServer } from './tdt-minecraft-server.js';
import { canJoinFromFancyMenu, configureFancyMenu, stageFancyMenu, isFancyMenuMod } from './tdt-fancy-menu.js';
import { attachGameStop, maximizeGameWindow } from './tdt-game-process.js';
import { defaultLauncherPreferences, gameDisplayModes } from '../../src/shared/launcher-preferences.js';
import { maxGameMemoryGiB } from '../launcher/tdt-launcher-preferences.js';

const memoryTargets = { calidad: 6144, equilibrado: 4096, rendimiento: 3072 };

export async function prepareGameModpack({ root, ready, fetchPackage, verifyMods = false, signal }) {
  const { profile, manifestId, visualId, commonMods = [], packagePath, menuPath } = ready;
  const gamePath = join(root, 'instances', profile);
  const sharedMods = commonMods.map(mod => ({
    id: mod.id, name: 'mods/' + mod.fileName, size: mod.sizeBytes, path: cachedCommonMod(dirname(packagePath), mod),
  }));
  if (!menuPath) {
    for (let index = sharedMods.length - 1; index >= 0; index--) {
      if (await isFancyMenuMod(sharedMods[index].path)) sharedMods.splice(index, 1);
    }
  }
  const restored = await prepareModpack({
    packagePath, gamePath, manifestId, visualId, sharedMods, verifyMods, signal,
    replacesMod: isFancyMenuMod,
  });
  await stageFancyMenu(gamePath, ready.menuPath);
  return { gamePath, restored };
}

export function gameMemoryMiB(profile, manualGiB, total = totalmem()) {
  const limit = maxGameMemoryGiB(total);
  if (Number.isInteger(manualGiB) && manualGiB >= 2 && limit >= 2) return Math.min(manualGiB, limit) * 1024;
  return Math.min(memoryTargets[profile], Math.max(1536, Math.floor(total / 1024 ** 2 / 2)));
}

export async function startMinecraft({ root, ready, getGameIdentity, fetchPackage, onProgress, serverAddress, backgroundUrl, preferences, lockFancyMenu, signal }) {
  const { forge, java, profile, resourcePath } = ready;
  signal.throwIfAborted();
  onProgress('Comprobando los mods…');
  const { gamePath } = await prepareGameModpack({ root, ready, fetchPackage, signal });
  signal.throwIfAborted();
  if (ready.menuPath) await configureFancyMenu(gamePath, serverAddress, backgroundUrl, fetchPackage, { modpackMode: lockFancyMenu });
  const { fullscreen, width, height, maximize } = gameDisplayModes[preferences?.displayMode] ?? gameDisplayModes[defaultLauncherPreferences.displayMode];
  const resolution = { fullscreen, width, height };
  await setMinecraftLaunchOptions(gamePath, resolution, preferences);
  try {
    await registerMinecraftServer(gamePath, serverAddress, {
      removeManaged: Boolean(ready.menuPath) && canJoinFromFancyMenu(serverAddress),
    });
  } catch (error) {
    console.warn('No se pudo actualizar la lista de servidores de Minecraft:', error.message);
  }
  signal.throwIfAborted();
  const version = await prepareMinecraftResources({
    resourcePath, forge, fetchPackage, signal: AbortSignal.any([signal, AbortSignal.timeout(15 * 60_000)]),
    onProgress: (done, total) => onProgress(`Preparando recursos de Minecraft… ${Math.floor(done / Math.max(total, 1) * 100)}%`),
  });

  signal.throwIfAborted();
  onProgress('Comprobando identidad de juego…');
  const identity = await getGameIdentity(signal);
  if (!/^[a-z0-9_]{1,16}$/i.test(identity?.name ?? '') || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identity?.uuid ?? '')) {
    throw new Error('TierraDeTodos devolvió una identidad de juego inválida.');
  }
  signal.throwIfAborted();
  onProgress('Abriendo Minecraft…');
  const env = { ...process.env, JAVA_HOME: dirname(dirname(java)) };
  for (const key of ['JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS', '_JAVA_OPTIONS', 'CLASSPATH']) delete env[key];
  const maxMemory = gameMemoryMiB(profile, preferences?.memoryGiB);
  const logPath = join(gamePath, 'logs', 'tdt-launch.log');
  await mkdir(dirname(logPath), { recursive: true });
  let spawned;
  const child = await launch({
    version, resourcePath, gamePath, javaPath: java,
    gameProfile: { name: identity.name, id: identity.uuid.replaceAll('-', '') }, accessToken: '0', userType: 'legacy',
    features: { offlineIdentity: { clientid: '0', auth_xuid: '0' } },
    maxMemory, minMemory: 512, launcherName: 'TDT', resolution,
    extraExecOption: { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    spawn(command, args, options) {
      signal.throwIfAborted();
      const process = spawn(command, args, options);
      attachGameStop(process, signal);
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
  if (maximize) maximizeGameWindow(child, signal);
  return { closed, logPath };
}
