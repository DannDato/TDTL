import { compareInstallationMods } from './tdt-mod-changes.js';
import { getVisualId, missingCommonMods, readCommonMods } from './tdt-common-mods.js';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { installationProfiles, isInstallationProfile } from '../../src/shared/installation-profiles.js';
import { downloadFile, writeDownload } from '../downloads/tdt-file-download.js';
import { extractPackage, hasPackageFiles } from './tdt-package-files.js';
import { findInstalledJava, findVerifiedJava, installForge, installJava, prepareJava, readForgeChecksum, resolveForge } from './tdt-forge.js';
import { prepareGameModpack, startMinecraft } from '../game/tdt-game.js';
import { visualMod } from '../game/tdt-game-modpack.js';
import { parseBackgroundUrl } from '../game/tdt-fancy-menu.js';
import { getLocalInstallations, removeLocalInstallations } from './tdt-installation-cleanup.js';
import { diskHeadroom, forgeDiskReserve, inspectZipSpace, installationDisk, javaDiskReserve } from './tdt-installation-space.js';

const artifactNames = { game: 'Juego', modpack: 'Modpack', menu: 'Configuración de FancyMenu', commonMod: 'Mod común' };
const kinds = ['game', 'modpack'];
const menuCacheName = menu => 'menu-' + createHash('sha256').update(menu.objectKey).digest('hex');
const profiles = Object.keys(installationProfiles);
const manifestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function sameRevision(local, remote) {
  return typeof local?.manifestId === 'string' && local.manifestId.toLowerCase() === remote.manifestId &&
    String(local.visualId ?? local.manifestId).toLowerCase() === getVisualId(remote);
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

async function writeJson(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2), { flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

const strongETag = /^"[\x21\x23-\x7e]+"$/;

async function discardModpack(archive) {
  await rm(archive + '.json', { force: true });
  await rm(archive, { force: true });
}

const modpackIdentity = (manifest, url) => ({
  manifestId: getVisualId(manifest), url: url.href, sizeBytes: manifest.modpack.sizeBytes,
});

async function readModpackPartial(archive, identity) {
  const saved = await readJson(archive + '.json');
  const partial = await lstat(archive).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const validPartial = saved && Object.entries(identity).every(([key, value]) => saved[key] === value) &&
    strongETag.test(saved.etag) && partial?.isFile() && partial.size > 0 && partial.size <= identity.sizeBytes;
  // Ask for the last byte as well if the ZIP finished before the previous launch was interrupted.
  return validPartial ? { offset: Math.min(partial.size, identity.sizeBytes - 1), etag: saved.etag } : { offset: 0, etag: null };
}

async function downloadModpack({ fetchPackage, url, archive, artifact, manifest, signal, onStart, onProgress, beforeWrite, expectedETag }) {
  const request = { signal, redirect: 'error', cache: 'no-store' };
  const identity = modpackIdentity(manifest, url);
  const partial = await readModpackPartial(archive, identity);
  let { offset } = partial;
  let response;
  if (offset) {
    response = await fetchPackage(url.href, {
      ...request, headers: { Range: `bytes=${offset}-`, 'If-Range': partial.etag },
    });
    const range = `bytes ${offset}-${artifact.sizeBytes - 1}/${artifact.sizeBytes}`;
    const validRange = response.status === 206 && response.body && response.headers.get('content-range') === range &&
      response.headers.get('etag') === partial.etag && ['identity', null].includes(response.headers.get('content-encoding'));
    if (!validRange) {
      if (![200, 206, 412, 416].includes(response.status)) {
        await response.body?.cancel();
        throw new Error(`La descarga respondió con HTTP ${response.status}.`);
      }
      offset = 0;
      if (response.status !== 200) {
        await response.body?.cancel();
        response = undefined;
      }
    }
  }
  if (!offset) {
    await discardModpack(archive);
    response ??= await fetchPackage(url.href, request);
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new Error(`La descarga respondió con HTTP ${response.status}.`);
    }
  }
  const etag = response.headers.get('etag');
  const encoding = response.headers.get('content-encoding');
  try {
    if (expectedETag && etag !== expectedETag) throw new Error('El modpack cambió después de comprobar el espacio. Reintenta la instalación.');
    await beforeWrite?.(offset);
    if (!offset && strongETag.test(etag) && (!encoding || encoding === 'identity')) {
      await writeJson(archive + '.json', { ...identity, etag });
    }
  } catch (error) {
    await response.body?.cancel();
    throw error;
  }
  onStart(offset);
  try {
    await writeDownload(response, archive, artifact, signal, onProgress, offset);
  } catch (error) {
    if (error.code === 'DOWNLOAD_TOO_LARGE') await discardModpack(archive);
    throw error;
  }
  return offset > 0;
}

function validateManifest(remote, profile) {
  if (remote?.profile !== profile || typeof remote.version !== 'string' || !remote.version ||
      typeof remote.manifestId !== 'string' || !manifestIdPattern.test(remote.manifestId)) {
    throw new Error('El manifiesto de este perfil no es válido.');
  }
  for (const kind of kinds) {
    const artifact = remote[kind];
    if (!Number.isSafeInteger(artifact?.sizeBytes) || artifact.sizeBytes < 1) {
      throw new Error(`El manifiesto contiene un paquete inválido (${artifactNames[kind]}).`);
    }
  }
  const menu = remote.fancyMenu?.enabled === true ? remote.fancyMenu.config : null;
  if (remote.fancyMenu?.enabled === true && (!menu || typeof menu.objectKey !== 'string' || !Number.isSafeInteger(menu.sizeBytes) || menu.sizeBytes < 22 || menu.sizeBytes > 64 * 1024 ** 2)) {
    throw new Error('El manifiesto contiene una configuración de FancyMenu inválida.');
  }
  return {
    ...(menu ? { menu: { objectKey: menu.objectKey, sizeBytes: menu.sizeBytes } } : {}),
    profile,
    manifestId: remote.manifestId.toLowerCase(),
    version: remote.version,
    publishedAt: typeof remote.publishedAt === 'string' ? remote.publishedAt : null,
    graphicsVariant: ['amd', 'nvidia'].includes(remote.graphicsVariant) ? remote.graphicsVariant : null,
    ...(remote.commonMods !== undefined || remote.visualId !== undefined
      ? { commonMods: readCommonMods(remote), visualId: getVisualId(remote) }
      : {}),
    backgroundUrl: parseBackgroundUrl(remote.backgroundUrl),
    serverAddress: typeof remote.serverAddress === 'string' && /^[a-z0-9.:[\]-]{1,255}$/i.test(remote.serverAddress)
      ? remote.serverAddress : null,
    game: {
      version: remote.game.version,
      sizeBytes: remote.game.sizeBytes,
      javaMajor: remote.game.javaMajor,
      loader: remote.game.loader ?? null,
    },
    modpack: {
      sizeBytes: remote.modpack.sizeBytes,
      objectKey: remote.modpack.objectKey,
    },
  };
}

function downloadUrl(artifact, apiOrigin, kind) {
  if (!URL.canParse(artifact.url ?? '')) throw new Error(`No hay enlace de descarga para ${artifactNames[kind]}.`);
  const url = new URL(artifact.url);
  if (url.username || url.password || (url.protocol !== 'https:' && url.origin !== apiOrigin)) {
    throw new Error(`El enlace de descarga de ${artifactNames[kind]} no es válido.`);
  }
  return url;
}

export function createInstallation({ root, beforeRemove, apiOrigin, getManifest, fetchPackage, lockFancyMenu, onChange, onGameChange = () => {} }) {
  const packages = join(root, 'packages');
  const settingsPath = join(root, 'profile.json');
  let status = { profile: '', phase: 'checking' };
  let job;
  let controller;
  let launchCheck;
  let runningGame;
  let recovered = false;
  let ready;
  const reviews = new Map();
  let gameStatus = { phase: 'idle' };

  const gameActive = () => ['checking', 'preparing', 'running'].includes(gameStatus.phase);
  function stopGame() {
    launchCheck?.abort();
    runningGame?.abort();
  }

  function publishGame(value) {
    gameStatus = value;
    onGameChange(value);
  }

  function publish(update) {
    status = { ...status, ...update };
    onChange(status);
  }

  async function rememberProfile(field, profile) {
    try {
      const saved = await readJson(settingsPath);
      await writeJson(settingsPath, { ...saved, [field]: profile });
    } catch (error) {
      console.warn('No se pudo guardar el último perfil de TDT:', error.message);
    }
  }

  async function packageExists(directory, signal, options) {
    const inventory = await readJson(join(directory, 'files.json'));
    return hasPackageFiles(join(directory, 'files'), inventory, signal, options);
  }

  function gamePaths(manifest, forge) {
    return {
      resourcePath: join(packages, `${forge.id}-java${forge.javaMajor}`, 'files'),
      packagePath: join(packages, `modpack-${getVisualId(manifest)}`),
      ...(manifest.menu ? { menuPath: join(packages, menuCacheName(manifest.menu)) } : {}),
    };
  }

  async function missingPackages(manifest, forge, signal, verifyChecksum = false) {
    const { resourcePath, packagePath, menuPath } = gamePaths(manifest, forge);
    const destinations = { game: dirname(resourcePath), modpack: packagePath, menu: menuPath };
    const missing = await Promise.all([...kinds, ...(menuPath ? ['menu'] : [])].map(async kind => {
      const destination = destinations[kind];
      const cached = await packageExists(destination, signal, { allowEmpty: kind === 'modpack', verifyChecksum });
      return cached ? null : { kind, destination, sizeBytes: manifest[kind].sizeBytes };
    }));
    return [...missing.filter(Boolean), ...await missingCommonMods(packages, manifest, signal)];
  }

  const packageBytes = entries => entries.reduce((total, entry) => total + entry.sizeBytes, 0);

  async function installedProfile(profile, signal, local, verifyChecksum = false) {
    if (local?.profile !== profile || typeof local.manifestId !== 'string' ||
        !manifestIdPattern.test(local.manifestId) || !local.game) return null;
    let forge;
    try {
      forge = resolveForge(local.game);
    } catch {
      return null;
    }
    if (!forge) return null;
    const paths = gamePaths(local, forge);
    const [game, mods, java, missingMods, menu] = await Promise.all([
      packageExists(dirname(paths.resourcePath), signal, { verifyChecksum }),
      packageExists(paths.packagePath, signal, { allowEmpty: true, verifyChecksum }),
      verifyChecksum ? findVerifiedJava(root, forge.javaMajor, signal) : findInstalledJava(root, forge.javaMajor),
      missingCommonMods(packages, local, signal),
      paths.menuPath ? packageExists(paths.menuPath, signal, { verifyChecksum }) : true,
    ]);
    signal.throwIfAborted();
    if (!game || !mods || !java || !menu || missingMods.length) return null;
    return {
      ...paths, forge, java, profile, manifestId: local.manifestId.toLowerCase(), version: local.version,
      visualId: getVisualId(local), commonMods: readCommonMods(local),
    };
  }

  async function inspectLocal(profile, signal) {
    const manifest = await readJson(join(root, profile + '.manifest.json'));
    const local = await installedProfile(profile, signal, manifest);
    return { local, version: typeof manifest?.version === 'string' ? manifest.version : null, incomplete: Boolean(manifest && !local) };
  }

  async function inspectRemote(profile, signal) {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
    let remote;
    try {
      remote = await getManifest(profile, requestSignal);
    } catch (error) {
      signal.throwIfAborted();
      if (error.status === 404) return { unpublished: true };
      if (error.status === 401 || error.status === 403) return { error: 'Vuelve a iniciar sesión en TierraDeTodos.' };
      if (error.status === 409 || error.status === 426) return { error: error.message };
      if (requestSignal.aborted || error.name === 'TimeoutError') return { error: 'La API de TierraDeTodos tardó demasiado en responder.' };
      if (error.status) return { error: 'La API de TierraDeTodos respondió con HTTP ' + error.status + '.' };
      return { error: 'Comprueba que la API de TierraDeTodos esté en ejecución y vuelve a intentar.' };
    }
    try {
      return checkRemoteManifest(remote, profile);
    } catch (error) {
      return { error: error.message };
    }
  }

  function checkRemoteManifest(remote, profile) {
    const manifest = validateManifest(remote, profile);
    const forge = resolveForge(remote.game);
    if (!forge) throw new Error('El manifiesto debe indicar un instalador de Forge compatible.');
    const urls = Object.fromEntries(kinds.map(kind => [kind, downloadUrl(remote[kind], apiOrigin, kind)]));
    if (manifest.menu) urls.menu = downloadUrl(remote.fancyMenu.config, apiOrigin, 'menu');
    const commonUrls = new Map((remote.commonMods ?? []).map(mod => [
      mod.id.toLowerCase(), downloadUrl(mod, apiOrigin, 'commonMod'),
    ]));
    return { manifest, forge, urls, commonUrls };
  }

  async function reviewProfile(profile, signal, javaPlans) {
    const [disk, online] = await Promise.all([
      inspectLocal(profile, signal).catch(() => ({ failed: true })),
      inspectRemote(profile, signal),
    ]);
    const estimate = await estimateDownload(disk, online, signal, javaPlans);
    signal.throwIfAborted();
    return { disk, online, estimate };
  }

  async function planInstallationDisk(manifest, urls, missing, javaPlan, signal) {
    const { allocation } = await installationDisk(root);
    const includesModpack = missing.some(entry => entry.kind === 'modpack');
    let modpack = null;
    let reusableBytes = 0;
    if (includesModpack) {
      const url = urls.modpack;
      const archive = join(packages, `.partial-${manifest.profile}.zip`);
      const [footprint, partial] = await Promise.all([
        inspectZipSpace(fetchPackage, url, manifest.modpack.sizeBytes, allocation, signal),
        readModpackPartial(archive, modpackIdentity(manifest, url)),
      ]);
      if (footprint.etag && footprint.etag === partial.etag) reusableBytes = partial.offset;
      modpack = footprint;
    }
    const bytes = packageBytes(missing) + (javaPlan.sizeBytes ?? 0) - reusableBytes;
    // Keep room for both the package cache and the copy used by Minecraft.
    const required = bytes + (modpack?.onDisk ?? 0) * 2 + packageBytes(manifest.commonMods ?? []) +
      (manifest.menu ? 512 * 1024 ** 2 : 0) +
      (javaPlan.sizeBytes ? javaDiskReserve : 0) +
      (missing.some(entry => entry.kind === 'game') ? forgeDiskReserve : 0) +
      (missing.length || javaPlan.sizeBytes ? diskHeadroom : 0);
    const { free } = await installationDisk(root);
    return { modpack, estimate: { bytes, required, free } };
  }

  async function estimateDownload(disk, { manifest, forge, urls }, signal, javaPlans = new Map()) {
    if (!manifest || disk.failed || sameRevision(disk.local, manifest)) return null;
    try {
      if (!javaPlans.has(forge.javaMajor)) {
        javaPlans.set(forge.javaMajor, findInstalledJava(root, forge.javaMajor).then(path =>
          path ? { path } : prepareJava({ root, version: forge.javaMajor, fetchPackage, signal })));
      }
      const [missing, javaPlan] = await Promise.all([missingPackages(manifest, forge, signal), javaPlans.get(forge.javaMajor)]);
      return (await planInstallationDisk(manifest, urls, missing, javaPlan, signal)).estimate;
    } catch {
      const drive = await installationDisk(root).catch(() => null);
      return { bytes: null, required: null, free: drive?.free ?? null, unavailable: true };
    }
  }

  function reviewStatus({ disk, online, estimate }) {
    const { local, version, incomplete, failed } = disk;
    const { manifest, unpublished } = online;
    let phase = 'offline';
    if (failed) phase = 'error';
    else if (unpublished) phase = 'unpublished';
    else if (manifest) {
      if (local) phase = sameRevision(local, manifest) ? 'current' : 'update';
      else phase = incomplete ? 'repair' : 'uninstalled';
    }
    return {
      phase,
      installed: Boolean(local),
      installedVersion: local?.version ?? null,
      incomplete: Boolean(incomplete),
      localVersion: version,
      availableVersion: manifest?.version ?? null,
      estimate: estimate ?? null,
      backgroundUrl: manifest?.backgroundUrl ?? null,
      error: failed ? 'No se pudo leer la instalación de este perfil.' : online.error ?? null,
    };
  }

  function showProfile(profile, completion = null) {
    const review = reviews.get(profile);
    const perProfile = Object.fromEntries([...reviews].map(([name, entry]) => [name, reviewStatus(entry)]));
    ready = review?.disk.local ?? null;
    status = { profile: profile || '', phase: 'select', profiles: perProfile, ...perProfile[profile], completion };
    onChange(status);
  }

  async function inspectProfiles(profile, signal) {
    const javaPlans = new Map();
    const [saved, results] = await Promise.all([
      readJson(settingsPath).catch(() => null),
      Promise.all(profiles.map(async name => [name, await reviewProfile(name, signal, javaPlans)])),
    ]);
    signal.throwIfAborted();
    for (const [name, review] of results) reviews.set(name, review);
    const fallback = [saved?.lastPlayedProfile, saved?.profile, ...profiles].find(name => reviews.get(name)?.disk.local);
    showProfile(profile ?? fallback);
  }

  async function restoreInstance(installation, signal) {
    try {
      await lstat(join(root, 'instances', installation.profile));
    } catch (error) {
      if (error.code === 'ENOENT') return 0;
      throw error;
    }
    const { restored } = await prepareGameModpack({ root, ready: installation, fetchPackage, verifyMods: true, signal });
    return restored;
  }

  async function verifyAndRepair(profile, signal) {
    const local = await readJson(join(root, profile + '.manifest.json'));
    const installed = await installedProfile(profile, signal, local, true);
    if (!installed) {
      return sync(profile, signal, { repair: true });
    }
    const restored = await restoreInstance(installed, signal);
    const online = reviews.get(profile)?.online ?? await inspectRemote(profile, signal);
    signal.throwIfAborted();
    reviews.set(profile, { disk: { local: installed, version: installed.version }, online });
    showProfile(profile);
    return { repaired: restored > 0 };
  }

  async function sync(selected, signal, { repair = false } = {}) {
    await mkdir(packages, { recursive: true });
    if (!recovered) {
      for (const entry of await readdir(packages, { withFileTypes: true })) {
        if (entry.isDirectory() && /^\.download-[a-z0-9]{6}$/i.test(entry.name)) {
          await rm(join(packages, entry.name), { recursive: true, force: true });
        }
      }
      recovered = true;
    }
    const manifestPath = join(root, selected + '.manifest.json');
    const local = await readJson(manifestPath);
    const remote = await getManifest(selected, AbortSignal.any([signal, AbortSignal.timeout(10_000)])).catch(error => {
      if (repair && error.status === 404) throw new Error('La versión instalada ya no está publicada y no se puede descargar para repararla.');
      throw error;
    });
    signal.throwIfAborted();
    const { manifest, forge, urls, commonUrls } = checkRemoteManifest(remote, selected);
    if (repair && typeof local?.manifestId === 'string' && manifestIdPattern.test(local.manifestId) &&
        !sameRevision(local, manifest)) {
      throw new Error(`La versión instalada ya no está disponible. Actualiza a la versión ${manifest.version} desde Inicio.`);
    }
    publish({ backgroundUrl: manifest.backgroundUrl, availableVersion: manifest.version });
    const [missing, javaPlan] = await Promise.all([
      missingPackages(manifest, forge, signal, repair),
      prepareJava({ root, version: forge.javaMajor, fetchPackage, signal }),
    ]);
    signal.throwIfAborted();
    let plan;
    try {
      plan = await planInstallationDisk(manifest, urls, missing, javaPlan, signal);
    } catch (error) {
      signal.throwIfAborted();
      const drive = await installationDisk(root).catch(() => null);
      publish({ estimate: { bytes: null, required: null, free: drive?.free ?? null, unavailable: true } });
      throw new Error('No se pudo calcular el espacio de instalación. Vuelve a comprobarlo.', { cause: error });
    }
    async function requireDisk(bytes, required) {
      signal.throwIfAborted();
      const { free } = await installationDisk(root);
      if (free >= required) return;
      publish({ estimate: { bytes, required, free } });
      throw new Error('No hay suficiente espacio en el disco de instalación.');
    }
    publish({ estimate: plan.estimate });
    await requireDisk(plan.estimate.bytes, plan.estimate.required);
    const partialModpack = join(packages, `.partial-${selected}.zip`);
    if (!missing.some(entry => entry.kind === 'modpack')) await discardModpack(partialModpack);
    const total = packageBytes(missing) + (javaPlan.sizeBytes ?? 0);
    let completed = 0;
    let lastUpdate;
    let sample;
    let bytesPerSecond;
    let progressStarted;
    function publishBytes(count) {
      const now = performance.now();
      const elapsed = now - sample.time;
      if (elapsed >= 500) {
        const rate = (count - sample.bytes) * 1000 / elapsed;
        bytesPerSecond = bytesPerSecond === null ? rate : 0.65 * bytesPerSecond + 0.35 * rate;
        sample = { time: now, bytes: count };
      }
      if (now - lastUpdate < 120) return;
      lastUpdate = now;
      publish({ received: completed + count, bytesPerSecond });
    }
    function beginDownload(artifact, offset = 0) {
      const now = performance.now();
      progressStarted ??= now;
      lastUpdate = now - 120;
      sample = { time: now, bytes: offset };
      bytesPerSecond = null;
      publish({ phase: 'downloading', artifact, received: completed + offset, bytesPerSecond });
    }
    async function transfer(download) {
      const stalled = new AbortController();
      const inactivity = setTimeout(() => stalled.abort(), 60_000);
      try {
        return await download(AbortSignal.any([signal, stalled.signal]), count => {
          inactivity.refresh();
          publishBytes(count);
        });
      } catch (error) {
        if (stalled.signal.aborted && !signal.aborted) throw new Error('La descarga se detuvo. Reintenta para continuar.');
        throw error;
      } finally {
        clearTimeout(inactivity);
      }
    }
    publish({ total, received: 0 });
    const java = javaPlan.path ?? await installJava({
      root, version: forge.javaMajor, prepared: javaPlan, fetchPackage, signal,
      onChange(update) {
        if (update.phase === 'downloading') beginDownload(update.artifact);
        else if (update.phase === 'installing') publish(update);
        else publishBytes(update.received);
      },
    });
    completed += javaPlan.sizeBytes ?? 0;
    for (const { kind, destination, sizeBytes, id, fileName } of missing) {
      signal.throwIfAborted();
      if (kind === 'commonMod') {
        const staging = await mkdtemp(join(packages, '.download-'));
        const archive = join(staging, 'mod.jar');
        try {
          await requireDisk(sizeBytes, sizeBytes * 2 + diskHeadroom);
          beginDownload(fileName);
          await transfer((transferSignal, progress) =>
            downloadFile(fetchPackage, commonUrls.get(id), archive, { sizeBytes }, transferSignal, progress));
          signal.throwIfAborted();
          await rename(archive, destination);
          completed += sizeBytes;
        } finally {
          await rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        }
        continue;
      }
      if (kind === 'menu') {
        const staging = await mkdtemp(join(packages, '.download-'));
        const archive = join(staging, 'menu.zip');
        try {
          await requireDisk(sizeBytes, sizeBytes + 512 * 1024 ** 2 + diskHeadroom);
          beginDownload(artifactNames.menu);
          await transfer((transferSignal, progress) => downloadFile(fetchPackage, urls.menu, archive, { sizeBytes }, transferSignal, progress));
          publish({ phase: 'installing', received: completed + sizeBytes });
          const files = join(staging, 'files');
          const inventory = await extractPackage(archive, files, signal, { verifyCrc: true, maxBytes: 256 * 1024 ** 2 });
          if (!inventory.every(file => file.name.startsWith('config/fancymenu/')) ||
              !['tdtl-main.txt', 'tdt-return-to-menu.txt'].every(name => inventory.some(file => file.name === 'config/fancymenu/customization/' + name))) {
            throw new Error('El ZIP de FancyMenu no contiene la configuración requerida.');
          }
          await writeJson(join(staging, 'files.json'), inventory);
          await rm(archive, { force: true });
          await rm(destination, { recursive: true, force: true });
          await rename(staging, destination);
          completed += sizeBytes;
        } finally {
          await rm(staging, { recursive: true, force: true });
        }
        continue;
      }
      const artifact = remote[kind];
      const forgeInstall = kind === 'game' ? forge : null;
      const url = urls[kind];
      const staging = forgeInstall ? await mkdtemp(join(packages, '.download-')) : null;
      const archive = forgeInstall ? join(staging, 'forge-installer.jar') : partialModpack;
      const files = join(destination, 'files');
      let installing = false;
      let committed = false;
      try {
        async function prepareDestination() {
          publish({ phase: 'installing', received: completed + sizeBytes });
          await rm(destination, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
          installing = true;
        }
        let inventory;
        if (forgeInstall) {
          await requireDisk(sizeBytes, sizeBytes + forgeDiskReserve + diskHeadroom);
          beginDownload('Forge');
          const download = { ...artifact, checksum: await readForgeChecksum(forgeInstall, fetchPackage, signal) };
          await transfer((transferSignal, progress) => downloadFile(fetchPackage, url, archive, download, transferSignal, progress));
          await prepareDestination();
          inventory = await installForge({ java, installer: archive, target: files, forge: forgeInstall, signal });
        } else {
          const download = () => transfer((transferSignal, progress) => downloadModpack({
            fetchPackage, url, archive, artifact, manifest, signal: transferSignal,
            expectedETag: plan.modpack.etag,
            beforeWrite: offset => requireDisk(sizeBytes - offset, sizeBytes - offset + plan.modpack.onDisk * 2 + diskHeadroom),
            onStart: offset => beginDownload(artifactNames[kind], offset), onProgress: progress,
          }));
          let retryInvalidArchive = await download();
          while (true) {
            await requireDisk(0, plan.modpack.onDisk * 2 + diskHeadroom);
            await prepareDestination();
            try {
              inventory = await extractPackage(archive, files, signal, { allowEmpty: true, verifyCrc: true });
              break;
            } catch (error) {
              if (signal.aborted || (error.code && !error.code.startsWith('Z_'))) throw error;
              await discardModpack(archive);
              if (!retryInvalidArchive) throw error;
              retryInvalidArchive = false;
              await rm(destination, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
              await download();
            }
          }
        }
        signal.throwIfAborted();
        await writeJson(join(destination, 'files.json'), inventory);
        committed = true;
        completed += sizeBytes;
        if (!forgeInstall) await discardModpack(archive);
      } finally {
        if (installing && !committed) {
          await rm(destination, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
        }
        if (staging) await rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    }

    signal.throwIfAborted();
    publish({ phase: 'installing', artifact: null, received: completed });
    if (!manifest.game.loader) {
      manifest.game.loader = { name: 'forge', version: forge.id.split('-').at(-1) };
    }
    const installed = {
      ...gamePaths(manifest, forge),
      forge, java, profile: selected, manifestId: manifest.manifestId, version: manifest.version,
      visualId: getVisualId(manifest), commonMods: manifest.commonMods ?? [],
    };
    if (manifest.visualId) {
      await prepareGameModpack({ root, ready: installed, fetchPackage, verifyMods: repair, signal });
    } else if (repair) {
      await restoreInstance(installed, signal);
    }
    signal.throwIfAborted();
    if (!sameRevision(local, manifest) || local.game?.loader?.name !== manifest.game.loader?.name) {
      await writeJson(manifestPath, manifest);
    }
    if (progressStarted !== undefined) {
      const remaining = 3000 - (performance.now() - progressStarted);
      if (remaining > 0) await delay(remaining, undefined, { signal });
    }
    if (!repair) await rememberProfile('profile', selected);
    reviews.set(selected, { disk: { local: installed, version: manifest.version }, online: { manifest } });
    showProfile(selected, repair ? null : {
      id: randomUUID(),
      kind: typeof local?.manifestId === 'string' && !sameRevision(local, manifest) ? 'update' : 'install',
    });
    if (repair) return { repaired: true };
  }

  function run(profile, operation, retry = 'check') {
    if (job) throw new Error('Espera a que termine la operación de instalación.');
    ready = null;
    controller = new AbortController();
    const { signal } = controller;
    const previous = profile === status.profile ? status : {};
    status = { ...previous, profile: profile ?? '', phase: 'checking', error: null, total: null, received: 0,
      bytesPerSecond: null, completion: null,
      artifact: null, profiles: status.profiles };
    onChange(status);
    job = operation(profile, signal)
      .catch((error) => {
        if (signal.aborted) {
          if (retry === 'repair') throw error;
          return;
        }
        const phase = error.status === 404 ? 'unpublished' : 'error';
        const message = error.code === 'ENOSPC' ? 'No hay suficiente espacio en disco.' : error.message;
        if (error.status === 404 && reviews.has(profile)) {
          reviews.set(profile, { disk: reviews.get(profile).disk, online: { unpublished: true } });
          showProfile(profile);
          return;
        }
        publish({ phase, error: message, retry });
        if (retry === 'repair') throw error;
      })
      .finally(() => { job = null; controller = null; });
    return job;
  }

  async function describe(manifest, visualUrl, signal) {
    if (!manifest) return null;
    const fingerprint = getVisualId(manifest);
    const inventory = await readJson(join(packages, 'modpack-' + fingerprint, 'files.json'));
    const visualMods = await (async () => {
      if (Array.isArray(inventory)) return inventory.map(visualMod).filter(Boolean);
      if (!visualUrl) return null;
      const result = await inspectZipSpace(fetchPackage, visualUrl, manifest.modpack.sizeBytes, 4096, signal, { includeMods: true });
      return result.mods;
    })().catch(() => null);
    return {
      version: manifest.version,
      publishedAt: manifest.publishedAt ?? null,
      graphicsVariant: manifest.graphicsVariant ?? null,
      minecraftVersion: manifest.game?.version ?? null,
      forgeVersion: manifest.game?.loader?.version ?? null,
      javaVersion: manifest.game?.javaMajor ?? null,
      forgeBytes: manifest.game?.sizeBytes ?? null,
      modpackBytes: manifest.modpack?.sizeBytes ?? null,
      commonMods: readCommonMods(manifest).map(({ id, fileName, sizeBytes }) => ({ fileName, sizeBytes, revision: id })),
      visualMods,
      launcherMods: [],
    };
  }

  return {
    async details(profile) {
      if (!isInstallationProfile(profile)) throw new Error('Perfil inválido.');
      const review = reviews.get(profile);
      const local = await readJson(join(root, profile + '.manifest.json'));
      const signal = AbortSignal.timeout(12_000);
      const [installed, published] = await Promise.all([
        describe(local, null, signal).catch(() => null),
        describe(review?.online.manifest, review?.online.urls?.modpack, signal),
      ]);
      const modChanges = installed && published && !sameRevision(local, review.online.manifest)
        ? compareInstallationMods(installed, published)
        : null;
      return { profile, installed, published, modChanges, estimate: review?.estimate ?? null };
    },
    list: () => getLocalInstallations(root, readJson),
    ensureGraphicsChangeAllowed() {
      if (job || gameActive()) throw new Error('Cierra Minecraft o espera a que termine la operación para cambiar la variante gráfica.');
    },
    async refreshGraphics() {
      if (!job && !gameActive()) await run(status.profile, inspectProfiles);
    },
    async remove(profile) {
      if (!isInstallationProfile(profile)) throw new Error('Perfil inválido.');
      if (gameActive()) throw new Error('Cierra Minecraft antes de eliminar una instalación.');
      if (job) throw new Error('Espera a que termine la operación de instalación.');

      const selected = status.profile;
      job = (async () => {
        publish({ phase: 'removing' });
        await mkdir(root, { recursive: true });
        await beforeRemove?.(profile);
        await removeLocalInstallations(root, profile, readJson);
        return getLocalInstallations(root, readJson);
      })();
      try {
        return await job;
      } finally {
        const review = reviews.get(profile);
        if (review) {
          const disk = await inspectLocal(profile, new AbortController().signal).catch(() => ({ failed: true }));
          reviews.set(profile, { ...review, disk });
        }
        job = null;
        showProfile(selected === profile ? '' : selected);
      }
    },
    inspect(profile, refresh = false) {
      if (profile !== undefined && profile !== '' && !isInstallationProfile(profile)) throw new Error('Perfil inválido.');
      if (gameActive()) {
        onChange(status);
        return;
      }
      if (profile === undefined && job) return job;
      if (!job && !refresh && (profile === '' || (reviews.has(profile) && !reviews.get(profile).online.error))) {
        showProfile(profile);
        return;
      }
      return run(profile, inspectProfiles);
    },
    start(profile) {
      if (!isInstallationProfile(profile) || profile !== status.profile) throw new Error('Selecciona un tipo de instalación.');
      if (gameActive()) throw new Error('Cierra Minecraft antes de cambiar la instalación.');
      return run(profile, sync, 'install');
    },
    repair(profile) {
      if (!isInstallationProfile(profile)) throw new Error('Perfil inválido.');
      if (gameActive()) throw new Error('Cierra Minecraft antes de reparar una instalación.');
      return run(profile, verifyAndRepair, 'repair');
    },
    getGameStatus: () => gameStatus,
    isGameActive: gameActive,
    isInstalling: () => Boolean(job),
    stopGame,
    async stopGameAndWait() {
      stopGame();
      const timeout = AbortSignal.timeout(15_000);
      while (gameActive() && !timeout.aborted) await delay(100);
      if (gameActive()) throw new Error('Minecraft sigue abierto. Ciérralo y vuelve a intentar cerrar sesión.');
    },
    async play(profile, preferences, getGameIdentity) {
      if (gameActive()) throw new Error('Minecraft ya se está abriendo o está abierto.');
      if (job || status.phase !== 'current') throw new Error('Espera a que termine la instalación.');
      if (!ready || ready.profile !== profile) throw new Error('Selecciona un perfil de Forge que esté instalado.');

      const check = new AbortController();
      launchCheck = check;
      try {
        publishGame({ phase: 'checking', message: 'Buscando actualizaciones…' });
        const online = await inspectRemote(profile, check.signal).catch(error => {
          if (!check.signal.aborted) throw error;
          return null;
        });
        if (!online || check.signal.aborted) {
          publishGame({ phase: 'idle' });
          return;
        }
        const disk = await inspectLocal(profile, check.signal).catch(() => ({ failed: true }));
        const estimate = await estimateDownload(disk, online, check.signal);
        if (check.signal.aborted) {
          publishGame({ phase: 'idle' });
          return;
        }
        reviews.set(profile, { disk, online, estimate });
        showProfile(profile);
        if (status.phase !== 'current') {
          publishGame({ phase: 'idle' });
          return;
        }
        publishGame({ phase: 'preparing', message: 'Preparando Minecraft…' });
        const { manifest } = online;
        const { closed, logPath } = await startMinecraft({
          root, ready, getGameIdentity, fetchPackage, preferences, lockFancyMenu, signal: check.signal, serverAddress: manifest.serverAddress, backgroundUrl: manifest.backgroundUrl,
          onProgress: (message) => publishGame({ phase: 'preparing', message }),
        });
        runningGame = check;
        if (!check.signal.aborted) {
          void rememberProfile('lastPlayedProfile', profile);
          publishGame({ phase: 'running', message: 'Minecraft abierto.' });
        }
        closed.then(({ code, signal }) => {
          runningGame = null;
          if (check.signal.aborted) {
            publishGame({ phase: 'idle' });
            return;
          }
          if (code !== 0 && !signal) console.error('Minecraft se cerró con código %s. Registro: %s', code, logPath);
          publishGame(code === 0 || signal
            ? { phase: 'idle' }
            : { phase: 'error', message: 'Minecraft se cerró inesperadamente.' });
        });
      } catch (error) {
        if (check.signal.aborted) {
          publishGame({ phase: 'idle' });
          return;
        }
        console.error('Error al iniciar Minecraft:', error);
        publishGame({ phase: 'error', message: error.message || 'Minecraft no pudo preparar sus bibliotecas o recursos.' });
      } finally {
        if (launchCheck === check) launchCheck = null;
      }
    },
    async cancel() {
      controller?.abort();
      launchCheck?.abort();
      await job?.catch(() => {});
    },
  };
}
