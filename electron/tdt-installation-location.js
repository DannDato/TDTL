import { execFile } from 'node:child_process';
import { cp, lstat, mkdir, mkdtemp, realpath, rename, rm } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const prepareUserStorage = String.raw`
$ErrorActionPreference = 'Stop'
$base = Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'Datech'
$shared = Join-Path $base 'NorteL'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
$administrators = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$trustedOwners = @($administrators.Value, $system.Value)

function Get-Directory($path) {
    $item = Get-Item -LiteralPath $path -Force
    if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Directorio de almacenamiento inválido: $path"
    }
    return $item
}

foreach ($path in @($base, $shared)) {
    $owner = (Get-Directory $path).GetAccessControl().GetOwner([Security.Principal.SecurityIdentifier]).Value
    if ($trustedOwners -notcontains $owner) { throw "Directorio compartido sin preparar: $path" }
}

$private = Join-Path $shared $identity.Value
if (-not (Test-Path -LiteralPath $private)) {
    $acl = [Security.AccessControl.DirectorySecurity]::new()
    $acl.SetOwner($identity)
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($principal in @($identity, $administrators, $system)) {
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            $principal, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'
        ))
    }
    [void] [IO.Directory]::CreateDirectory($private, $acl)
}
if ((Get-Directory $private).GetAccessControl().GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $identity.Value) {
    throw "El directorio personal no pertenece a la cuenta actual."
}
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::WriteLine($private)
`;

async function directoryExists(path) {
  try {
    if (!(await lstat(path)).isDirectory()) throw new Error('Se esperaba una carpeta de instalación.');
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function migrateInstallation(userData, privateRoot, scope) {
  if (!/^[0-9a-f]{16}$/.test(scope)) throw new Error('Ámbito de instalación inválido.');
  const previous = join(userData, 'installation', scope);
  const destination = join(privateRoot, scope);
  if (!relative(previous, destination) || await directoryExists(destination) || !await directoryExists(previous)) {
    return destination;
  }

  // Copiar hace que los archivos hereden los permisos del directorio personal nuevo.
  const expected = join(await realpath(userData), 'installation', scope);
  if (relative(expected, await realpath(previous))) throw new Error('La carpeta anterior no es una ruta directa.');
  await mkdir(privateRoot, { recursive: true });
  const staging = await mkdtemp(join(privateRoot, '.migration-'));
  try {
    const copy = join(staging, scope);
    await cp(previous, copy, { recursive: true, errorOnExist: true, force: false });
    await rename(copy, destination);
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }

  try {
    if (!relative(expected, await realpath(previous))) {
      await rm(previous, { recursive: true, maxRetries: 3, retryDelay: 100 });
    }
  } catch (error) {
    console.warn('Se conservó una copia de la instalación anterior:', error.code ?? error.message);
  }
  return destination;
}

export async function locateInstallation(userData, scope) {
  if (process.platform !== 'win32') return join(userData, 'installation', scope);
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = Buffer.from(prepareUserStorage, 'utf16le').toString('base64');
  const { stdout } = await run(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', command], {
    timeout: 15_000, windowsHide: true,
  });
  const privateRoot = stdout.trim();
  if (!isAbsolute(privateRoot)) throw new Error('No se encontró la carpeta de ProgramData.');
  return migrateInstallation(userData, privateRoot, scope);
}
