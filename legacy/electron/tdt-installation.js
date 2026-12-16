import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isInstallationProfile } from '../../src/shared/installation-profiles.js';
import { downloadFile, extractPackage, hasPackageFiles } from './tdt-package-files.js';
import { ensureJava, findInstalledJava, installForge, readForgeChecksum, resolveForge } from './tdt-forge.js';
import { startMinecraft } from './tdt-game.js';
import { getLocalInstallations, removeLocalInstallations } from './tdt-installation-cleanup.js';

const artifactNames = { game: 'Juego', modpack: 'Modpack' };
const kinds = Object.keys(artifactNames);
const manifestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
  return {
    profile,
    manifestId: remote.manifestId.toLowerCase(),
    version: remote.version,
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

export function createInstallation({ root, apiOrigin, getManifest, fetchPackage, onChange, onGameChange = () => {} }) {
  const packages = join(root, 'packages');
  const settingsPath = join(root, 'profile.json');
  let status = { profile: '', phase: 'checking' };
  let job;
  let controller;
  let launchCheck;
  let recovered = false;
  let ready;
  let gameStatus = { phase: 'idle' };

  const gameActive = () => ['checking', 'preparing', 'running'].includes(gameStatus.phase);
  function publishGame(value) {
    gameStatus = value;
    onGameChange(value);
  }

  function publish(update) {
    status = { ...status, ...update };
    onChange(status);
  }

  async function packageExists(directory, signal) {
    const inventory = await readJson(join(directory, 'files.json'));
    return hasPackageFiles(join(directory, 'files'), inventory, signal);
  }

  function gamePaths(manifest, forge) {
    return {
      resourcePath: join(packages, `${forge.id}-java${forge.javaMajor}`, 'files'),
      packagePath: join(packages, `modpack-${manifest.manifestId}`),
    };
  }

  async function installedProfile(profile, signal) {
    const local = await readJson(join(root, profile + '.manifest.json'));
    if (local?.profile !== profile || !manifestIdPattern.test(local.manifestId) || !local.game) return null;
    const forge = resolveForge(local.game);
    if (!forge) return null;
    const paths = gamePaths(local, forge);
    const [game, mods, java] = await Promise.all([
      packageExists(dirname(paths.resourcePath), signal),
      packageExists(paths.packagePath, signal),
      findInstalledJava(root, forge.javaMajor),
    ]);
    signal.throwIfAborted();
    if (!game || !mods || !java) return null;
    return { ...paths, forge, java, profile, manifestId: local.manifestId, version: local.version };
  }

  async function inspect(profile, signal) {
    let local;
    if (profile === undefined) {
      const saved = await readJson(settingsPath);
      const { versions } = await getLocalInstallations(root, readJson);
      const candidates = [...new Set([saved?.profile, ...versions.map(entry => entry.profile)])];
      for (const candidate of candidates.filter(isInstallationProfile)) {
        local = await installedProfile(candidate, signal);
        if (local) break;
      }
    } else if (profile) {
      local = await installedProfile(profile, signal);
    }
    signal.throwIfAborted();
    if (!local) {
      publish({ phase: profile ? 'uninstalled' : 'select' });
      return;
    }

    const selected = local.profile;
    publish({ profile: selected });
    let remote;
    try {
      remote = await getManifest(selected, AbortSignal.any([signal, AbortSignal.timeout(4_000)]));
    } catch {
      signal.throwIfAborted();
    }
    if (remote?.profile === selected && manifestIdPattern.test(remote.manifestId) &&
        remote.manifestId.toLowerCase() !== local.manifestId.toLowerCase()) {
      publish({ phase: 'update', version: local.version, availableVersion: remote.version });
      return;
    }
    ready = local;
    publish({ phase: 'current', version: local.version });
  }

  async function sync(selected, signal) {
    await mkdir(packages, { recursive: true });
    if (!recovered) {
      for (const entry of await readdir(packages, { withFileTypes: true })) {
        if (entry.isDirectory() && /^\.download-[a-z0-9]{6}$/i.test(entry.name)) {
          await rm(join(packages, entry.name), { recursive: true, force: true });
        }
      }
      recovered = true;
    }
    await writeJson(settingsPath, { profile: selected });
    const manifestPath = join(root, selected + '.manifest.json');
    const local = await readJson(manifestPath);
    const remote = await getManifest(selected, signal);
    signal.throwIfAborted();
    const manifest = validateManifest(remote, selected);
    const forge = resolveForge(remote.game);
    if (!forge) throw new Error('El manifiesto debe indicar un instalador de Forge compatible.');
    let progressStarted;
    function publishProgress(update) {
      if (update.phase === 'downloading') progressStarted ??= performance.now();
      publish(update);
    }
    const java = await ensureJava({ root, version: forge.javaMajor, fetchPackage, signal, onChange: publishProgress });
    const missing = [];

    for (const kind of kinds) {
      const artifact = remote[kind];
      const forgeInstall = kind === 'game' ? forge : null;
      const key = forgeInstall ? `${forgeInstall.id}-java${forgeInstall.javaMajor}` : `${kind}-${manifest.manifestId}`;
      const destination = join(packages, key);
      if (!await packageExists(destination, signal)) {
        missing.push({ kind, artifact, destination, forgeInstall });
      }
    }

    const total = missing.reduce((sum, { artifact }) => sum + artifact.sizeBytes, 0);
    let completed = 0;
    for (const { kind, artifact, destination, forgeInstall } of missing) {
      signal.throwIfAborted();
      const url = downloadUrl(artifact, apiOrigin, kind);
      const staging = await mkdtemp(join(packages, '.download-'));
      const archive = join(staging, forgeInstall ? 'forge-installer.jar' : 'download');
      const files = join(destination, 'files');
      let installing = false;
      let committed = false;
      try {
        let lastUpdate = 0;
        publishProgress({ phase: 'downloading', version: manifest.version, artifact: forgeInstall ? 'Forge' : artifactNames[kind], received: completed, total });
        const download = forgeInstall ? { ...artifact, checksum: await readForgeChecksum(forgeInstall, fetchPackage, signal) } : artifact;
        await downloadFile(fetchPackage, url, archive, download, AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]), (count) => {
          if (Date.now() - lastUpdate < 120) return;
          lastUpdate = Date.now();
          publish({ received: completed + count });
        });
        completed += artifact.sizeBytes;
        publish({ phase: 'installing', received: completed });
        let inventory;
        await rm(destination, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        installing = true;
        if (forgeInstall) {
          inventory = await installForge({ java, installer: archive, target: files, forge: forgeInstall, signal });
        } else {
          inventory = await extractPackage(archive, files, signal);
          await rm(archive);
        }
        signal.throwIfAborted();
        await writeJson(join(destination, 'files.json'), inventory);
        committed = true;
      } finally {
        if (installing && !committed) {
          await rm(destination, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
        }
        await rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    }

    signal.throwIfAborted();
    if (!manifest.game.loader) {
      manifest.game.loader = { name: 'forge', version: forge.id.split('-').at(-1) };
    }
    if (local?.manifestId !== manifest.manifestId || local.game?.loader?.name !== manifest.game.loader?.name) {
      await writeJson(manifestPath, manifest);
    }
    if (progressStarted !== undefined) {
      const remaining = 3000 - (performance.now() - progressStarted);
      if (remaining > 0) await delay(remaining, undefined, { signal });
    }
    ready = {
      ...gamePaths(manifest, forge),
      forge, java, profile: selected, manifestId: manifest.manifestId,
    };
    publish({ phase: 'current', version: manifest.version, artifact: null });
  }

  function run(profile, operation) {
    if (job) throw new Error('Espera a que termine la operación de instalación.');
    ready = null;
    controller = new AbortController();
    const { signal } = controller;
    status = { profile: profile ?? '', phase: 'checking' };
    onChange(status);
    job = operation(profile, signal)
      .catch((error) => {
        if (signal.aborted) return;
        const phase = error.status === 404 ? 'unpublished' : 'error';
        const message = error.code === 'ENOSPC' ? 'No hay suficiente espacio en disco.' : error.message;
        publish({ phase, error: message });
      })
      .finally(() => { job = null; controller = null; });
    return job;
  }

  return {
    list: () => getLocalInstallations(root, readJson),
    async remove(profile) {
      if (!isInstallationProfile(profile)) throw new Error('Perfil inválido.');
      if (gameActive()) throw new Error('Cierra Minecraft antes de eliminar una instalación.');
      if (job) throw new Error('Espera a que termine la operación de instalación.');

      const previous = status;
      const removesSelected = profile === previous.profile;
      job = (async () => {
        publish({ phase: 'removing' });
        await mkdir(root, { recursive: true });
        if (removesSelected) ready = null;
        await removeLocalInstallations(root, profile, readJson);
        return getLocalInstallations(root, readJson);
      })();
      try {
        return await job;
      } finally {
        job = null;
        status = removesSelected ? { profile: '', phase: 'select' } : previous;
        onChange(status);
      }
    },
    inspect(profile) {
      if (profile !== undefined && profile !== '' && !isInstallationProfile(profile)) throw new Error('Perfil inválido.');
      if (gameActive()) {
        onChange(status);
        return;
      }
      if (profile === undefined && job) return job;
      return run(profile, inspect);
    },
    start(profile) {
      if (!isInstallationProfile(profile) || profile !== status.profile) throw new Error('Selecciona un tipo de instalación.');
      if (gameActive()) throw new Error('Cierra Minecraft antes de cambiar la instalación.');
      return run(profile, sync);
    },
    getGameStatus: () => gameStatus,
    async play(username, profile) {
      if (gameActive()) throw new Error('Minecraft ya se está abriendo o está abierto.');
      if (job || status.phase !== 'current') throw new Error('Espera a que termine la instalación.');
      if (!ready || ready.profile !== profile) throw new Error('Selecciona un perfil de Forge que esté instalado.');

      const check = new AbortController();
      launchCheck = check;
      try {
        publishGame({ phase: 'checking', message: 'Buscando actualizaciones…' });
        let manifest;
        try {
          const remote = await getManifest(profile, AbortSignal.any([check.signal, AbortSignal.timeout(10_000)]));
          check.signal.throwIfAborted();
          manifest = validateManifest(remote, profile);
        } catch (error) {
          if (check.signal.aborted) {
            publishGame({ phase: 'idle' });
            return;
          }
          const message = error.status === 404
            ? 'Este perfil no tiene una versión publicada.'
            : 'No se pudo comprobar si hay actualizaciones. Vuelve a pulsar Iniciar para reintentar.';
          publishGame({ phase: 'error', message });
          return;
        } finally {
          launchCheck = null;
        }
        if (manifest.manifestId !== ready.manifestId.toLowerCase()) {
          ready = null;
          publish({ phase: 'update', availableVersion: manifest.version });
          publishGame({ phase: 'idle' });
          return;
        }
        publishGame({ phase: 'preparing', message: 'Preparando Minecraft…' });
        const { closed, logPath } = await startMinecraft({
          root, ready, username, fetchPackage, serverAddress: manifest.serverAddress,
          onProgress: (message) => publishGame({ phase: 'preparing', message }),
        });
        publishGame({ phase: 'running', message: 'Minecraft abierto.' });
        closed.then(({ code, signal }) => {
          if (code !== 0 && !signal) console.error('Minecraft se cerró con código %s. Registro: %s', code, logPath);
          publishGame(code === 0 || signal
            ? { phase: 'idle' }
            : { phase: 'error', message: 'Minecraft se cerró inesperadamente.' });
        });
      } catch (error) {
        console.error('Error al iniciar Minecraft:', error);
        publishGame({ phase: 'error', message: error.message || 'Minecraft no pudo preparar sus bibliotecas o recursos.' });
      }
    },
    async cancel() {
      controller?.abort();
      launchCheck?.abort();
      await job?.catch(() => {});
    },
  };
}
