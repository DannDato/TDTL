import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultProfile, isInstallationProfile } from './src/installation-profiles.js';
import { downloadFile, extractPackage, hasPackageFiles, movePackage } from './tdt-package-files.js';
import { ensureJava, installForge, readForgeChecksum, resolveForge } from './tdt-forge.js';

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

export function createInstallation({ root, apiOrigin, getManifest, fetchPackage, onChange }) {
  const packages = join(root, 'packages');
  const settingsPath = join(root, 'profile.json');
  let status = { profile: defaultProfile, phase: 'checking' };
  let job;
  let controller;
  let recovered = false;

  function publish(update) {
    status = { ...status, ...update };
    onChange(status);
  }

  async function sync(profile, signal) {
    const saved = profile === undefined ? await readJson(settingsPath) : null;
    const selected = profile ?? (isInstallationProfile(saved?.profile) ? saved.profile : defaultProfile);
    signal.throwIfAborted();
    status = { profile: selected, phase: 'checking' };
    onChange(status);
    await mkdir(packages, { recursive: true });
    if (!recovered) {
      for (const entry of await readdir(packages, { withFileTypes: true })) {
        if (entry.isDirectory() && /^\.download-[a-z0-9]{6}$/i.test(entry.name)) {
          await rm(join(packages, entry.name), { recursive: true, force: true });
        }
      }
      recovered = true;
    }
    if (profile !== undefined) await writeJson(settingsPath, { profile: selected });
    const manifestPath = join(root, selected + '.manifest.json');
    const local = await readJson(manifestPath);
    const remote = await getManifest(selected, signal);
    signal.throwIfAborted();
    const manifest = validateManifest(remote, selected);
    const forge = resolveForge(remote.game);
    const java = forge ? await ensureJava({ root, version: forge.javaMajor, fetchPackage, signal, onChange: publish }) : null;
    const missing = [];

    for (const kind of kinds) {
      const artifact = remote[kind];
      const forgeInstall = kind === 'game' ? forge : null;
      const key = forgeInstall ? `${forgeInstall.id}-java${forgeInstall.javaMajor}` : `${kind}-${manifest.manifestId}`;
      const destination = join(packages, key);
      const inventory = await readJson(join(destination, 'files.json'));
      if (!await hasPackageFiles(join(destination, 'files'), inventory, signal)) {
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
      const files = join(forgeInstall ? destination : staging, 'files');
      let forgeStarted = false;
      let committed = false;
      try {
        let lastUpdate = 0;
        publish({ phase: 'downloading', version: manifest.version, artifact: forgeInstall ? 'Forge' : artifactNames[kind], received: completed, total });
        const download = forgeInstall ? { ...artifact, checksum: await readForgeChecksum(forgeInstall, fetchPackage, signal) } : artifact;
        await downloadFile(fetchPackage, url, archive, download, AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]), (count) => {
          if (Date.now() - lastUpdate < 120) return;
          lastUpdate = Date.now();
          publish({ received: completed + count });
        });
        completed += artifact.sizeBytes;
        publish({ phase: 'installing', received: completed });
        let inventory;
        if (forgeInstall) {
          await rm(destination, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
          forgeStarted = true;
          inventory = await installForge({ java, installer: archive, target: files, forge: forgeInstall, signal });
        } else if (kind === 'game' && url.pathname.toLowerCase().endsWith('.jar')) {
          await mkdir(files);
          await rename(archive, join(files, 'game.jar'));
          inventory = [{ name: 'game.jar', size: artifact.sizeBytes }];
        } else {
          inventory = await extractPackage(archive, files, signal);
          await rm(archive);
        }
        signal.throwIfAborted();
        if (forgeInstall) {
          await writeJson(join(destination, 'files.json'), inventory);
        } else {
          await writeJson(join(staging, 'files.json'), inventory);
          await rm(destination, { recursive: true, force: true });
          await movePackage(staging, destination, signal);
        }
        committed = true;
      } finally {
        if (forgeStarted && !committed) {
          await rm(destination, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
        }
        await rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    }

    signal.throwIfAborted();
    if (local?.manifestId !== manifest.manifestId) await writeJson(manifestPath, manifest);
    publish({ phase: 'current', version: manifest.version, artifact: null });
  }

  return {
    start(profile) {
      if (profile !== undefined && !isInstallationProfile(profile)) throw new Error('Perfil inválido.');
      if (job) return job;
      controller = new AbortController();
      const { signal } = controller;
      job = sync(profile, signal)
        .catch((error) => {
          if (signal.aborted) return;
          const phase = error.status === 404 ? 'unpublished' : 'error';
          const errorMessage = error.code === 'ENOSPC' ? 'No hay suficiente espacio en disco.' : error.message;
          publish({ phase, error: errorMessage });
        })
        .finally(() => { job = null; controller = null; });
      return job;
    },
    async cancel() {
      controller?.abort();
      await job;
    },
  };
}
