import { execFile, spawn } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { downloadFile } from '../downloads/tdt-file-download.js';
import { extractPackage, fileCrc32 } from './tdt-package-files.js';
import { javaDiskReserve } from './tdt-installation-space.js';

const run = promisify(execFile);
const forgeOrigin = 'https://maven.minecraftforge.net';
const checksumPattern = /^[\da-f]{64}$/i;
const minecraftVersion = /^\d+\.\d+(?:\.\d+)?$/;
const forgeVersion = /^\d+\.\d+\.\d+$/;
const runtimeExecutable = /^(?:jdk-[a-z0-9+._-]+\/)?bin\/java\.exe$/i;

const runtimeArch = { x64: 'x64', arm64: 'aarch64' }[process.arch];

export function resolveForge(game) {
  const name = URL.canParse(game.url) ? new URL(game.url).pathname.split('/').at(-1) : '';
  const inferred = /^forge-(\d+\.\d+(?:\.\d+)?)-(\d+\.\d+\.\d+)-installer\.jar$/i.exec(name);
  const configured = game.loader?.name?.toLowerCase();
  if (configured !== 'forge' && !inferred) return null;
  const version = configured === 'forge' ? game.loader.version : inferred[2];
  if (!minecraftVersion.test(game.version) || !forgeVersion.test(version) ||
      (configured && configured !== 'forge') || (inferred && (inferred[1] !== game.version || inferred[2] !== version))) {
    throw new Error('La versión de Forge del enlace no coincide con el manifiesto.');
  }
  if (!Number.isInteger(game.javaMajor) || game.javaMajor < 8 || game.javaMajor > 99) {
    throw new Error('El manifiesto debe indicar la versión de Java requerida por Forge.');
  }
  const release = `${game.version}-${version}`;
  return {
    id: `${game.version}-forge-${version}`,
    minecraft: game.version,
    javaMajor: game.javaMajor,
    officialUrl: `${forgeOrigin}/net/minecraftforge/forge/${release}/forge-${release}-installer.jar`,
  };
}

export async function readForgeChecksum(forge, fetchPackage, signal) {
  const response = await fetchPackage(`${forge.officialUrl}.sha256`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), redirect: 'error',
  });
  const checksum = response.ok ? (await response.text()).trim() : '';
  if (!checksumPattern.test(checksum)) throw new Error('No se pudo verificar el instalador con el checksum oficial de Forge.');
  return checksum;
}

async function verifyJava(executable, version, signal) {
  const { stderr, stdout } = await run(executable, ['-version'], { signal, timeout: 10_000, windowsHide: true });
  const match = /(?:openjdk|java) version "(?:1\.)?(\d+)/i.exec(stderr + stdout);
  if (Number(match?.[1]) !== version) throw new Error('El runtime de Java no corresponde a la versión solicitada.');
}

export async function prepareJava({ root, version, fetchPackage, signal }) {
  const arch = runtimeArch;
  if (process.platform !== 'win32' || !arch) throw new Error('La instalación automática de Java requiere Windows x64 o ARM64.');
  let previous;
  try {
    const cached = await readCachedJava(root, version);
    previous = cached.directory;
    if (cached.path) {
      const path = cached.path;
      await verifyJava(path, version, signal);
      return { path };
    }
  } catch (error) {
    signal.throwIfAborted();
    if (error.code === 'EACCES') throw error;
  }

  const assetsUrl = new URL(`https://api.adoptium.net/v3/assets/latest/${version}/hotspot`);
  assetsUrl.search = new URLSearchParams({ architecture: arch, image_type: 'jre', os: 'windows', vendor: 'eclipse' });
  const response = await fetchPackage(assetsUrl.href, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), redirect: 'error',
  });
  if (!response.ok) throw new Error(`No se encontró Java ${version} para este equipo.`);
  const assets = await response.json();
  const binary = Array.isArray(assets) && assets.find(asset => asset.version?.major === version)?.binary?.package;
  const link = URL.canParse(binary?.link ?? '') ? new URL(binary.link) : null;
  if (link?.origin !== 'https://github.com' || !link.pathname.startsWith(`/adoptium/temurin${version}-binaries/releases/download/`) ||
      !link.pathname.endsWith('.zip') || !Number.isSafeInteger(binary.size) || binary.size < 1 ||
      binary.size > 512 * 1024 ** 2 || !checksumPattern.test(binary.checksum ?? '')) {
    throw new Error('Adoptium no devolvió un paquete de Java válido.');
  }
  return { previous, link, sizeBytes: binary.size, checksum: binary.checksum };
}

export async function installJava({ root, version, prepared, fetchPackage, signal, onChange }) {
  const runtimeRoot = join(root, 'runtime');
  const key = `java-${version}-${runtimeArch}`;
  const marker = join(runtimeRoot, `${key}.json`);
  const { previous, link, sizeBytes, checksum } = prepared;
  await mkdir(runtimeRoot, { recursive: true });
  const staging = await mkdtemp(join(runtimeRoot, `${key}-`));
  const archive = join(staging, 'runtime.zip');
  const files = join(staging, 'files');
  let committed = false;
  try {
    const artifact = `Java ${version}`;
    onChange({ phase: 'downloading', artifact });
    await downloadFile(fetchPackage, link, archive, { sizeBytes, checksum, allowRedirect: true },
      AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]), received => onChange({ received }));
    onChange({ phase: 'installing', received: sizeBytes });
    const inventory = await extractPackage(archive, files, signal, { maxBytes: javaDiskReserve });
    const executable = inventory.find(file => runtimeExecutable.test(file.name))?.name;
    if (!executable) throw new Error('El paquete de Java no contiene java.exe.');
    const path = join(files, ...executable.split('/'));
    await verifyJava(path, version, signal);
    await rm(archive);
    signal.throwIfAborted();
    const pending = join(staging, 'runtime.json');
    await writeFile(pending, JSON.stringify({ directory: staging.slice(runtimeRoot.length + 1), executable }));
    await rename(pending, marker);
    committed = true;
    if (previous) await rm(previous, { recursive: true, force: true }).catch(() => {});
    return path;
  } finally {
    if (!committed) await rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

async function readCachedJava(root, version) {
  const key = `java-${version}-${runtimeArch}`;
  const runtime = join(root, 'runtime');
  const { directory, executable } = JSON.parse(await readFile(join(runtime, key + '.json'), 'utf8')) ?? {};
  if (typeof directory !== 'string' || !new RegExp(`^${key}-[a-z0-9]{6}$`, 'i').test(directory)) return {};
  const target = join(runtime, directory);
  return {
    directory: target,
    path: typeof executable === 'string' && runtimeExecutable.test(executable)
      ? join(target, 'files', ...executable.split('/'))
      : null,
  };
}

export async function findInstalledJava(root, version) {
  try {
    const { path } = await readCachedJava(root, version);
    if (path && (await lstat(path)).isFile()) return path;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  return null;
}

export async function findVerifiedJava(root, version, signal) {
  const path = await findInstalledJava(root, version);
  if (!path) return null;
  try {
    await verifyJava(path, version, signal);
    return path;
  } catch {
    signal.throwIfAborted();
    return null;
  }
}

export async function installForge({ java, installer, target, forge, signal }) {
  await mkdir(target, { recursive: true });
  await writeFile(join(target, 'launcher_profiles.json'), '{"profiles":{}}', { flag: 'wx' });
  const env = { ...process.env, JAVA_HOME: dirname(dirname(java)) };
  for (const key of ['JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS', '_JAVA_OPTIONS', 'CLASSPATH']) delete env[key];

  const installerSignal = AbortSignal.any([signal, AbortSignal.timeout(15 * 60_000)]);
  installerSignal.throwIfAborted();
  const child = spawn(java, ['-jar', installer, '--installClient', target], {
    cwd: target, env, signal: installerSignal, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let failure;
  const collect = (chunk) => { output = (output + chunk).slice(-2400); };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  child.on('error', (error) => { failure = error; });
  const exit = await new Promise((resolve) => child.once('close', resolve));
  signal.throwIfAborted();
  if (exit !== 0 || failure) {
    console.error('Instalador de Forge:', failure?.message ?? `Código de salida ${exit}`, output);
    throw new Error(installerSignal.aborted
      ? 'Forge superó el tiempo máximo de instalación.'
      : 'Forge no pudo completar la instalación. Revisa tu conexión y vuelve a intentar.');
  }

  const profilePath = `versions/${forge.id}/${forge.id}.json`;
  const vanillaPath = `versions/${forge.minecraft}/${forge.minecraft}.jar`;
  const profile = JSON.parse(await readFile(join(target, ...profilePath.split('/')), 'utf8'));
  if (profile.id !== forge.id || profile.inheritsFrom !== forge.minecraft || !profile.mainClass) {
    throw new Error('Forge generó un perfil que no corresponde a la versión solicitada.');
  }
  const vanilla = await lstat(join(target, ...vanillaPath.split('/')));
  if (!vanilla.isFile() || !vanilla.size) throw new Error('Forge no instaló el cliente de Minecraft requerido.');

  const inventory = [];
  for (const entry of await readdir(target, { recursive: true, withFileTypes: true })) {
    signal.throwIfAborted();
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const name = file.slice(target.length + 1).replaceAll('\\', '/');
    inventory.push({ name, size: (await lstat(file)).size, crc32: await fileCrc32(file, signal) });
  }
  return inventory;
}
