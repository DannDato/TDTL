import { execFile } from 'node:child_process';
import { join } from 'node:path';

export function attachGameStop(child, signal) {
  let closing = false;
  let fallback;

  function terminate() {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  }

  function stop() {
    if (closing || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
    closing = true;

    if (process.platform !== 'win32') {
      terminate();
      return;
    }

    const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const command = '$p = Get-Process -Id ' + child.pid + ' -ErrorAction SilentlyContinue; if ($p) { $p.CloseMainWindow() }';
    execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true,
      timeout: 4000,
    }, (error, output) => {
      // Java may still be starting and have no window to close.
      if (error || output.trim() !== 'True') terminate();
    });

    fallback = setTimeout(terminate, 4000);
    fallback.unref();
  }

  child.once('exit', () => {
    clearTimeout(fallback);
    signal?.removeEventListener('abort', stop);
  });
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) stop();
}

export function maximizeGameWindow(child, signal) {
  if (process.platform !== 'win32' || !Number.isInteger(child.pid) || signal.aborted) return;
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class TdtGameWindow { [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int command); [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window); }'
$deadline = [DateTime]::UtcNow.AddSeconds(120)
while ([DateTime]::UtcNow -lt $deadline) {
  $game = Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue
  if (!$game -or $game.HasExited) { exit 0 }
  $handle = $game.MainWindowHandle
  if ($handle -ne [IntPtr]::Zero -and $game.MainWindowTitle -like 'Minecraft*') {
    if ([TdtGameWindow]::IsZoomed($handle)) { exit 0 }
    [void][TdtGameWindow]::ShowWindowAsync($handle, 3)
    Start-Sleep -Milliseconds 500
    if ([TdtGameWindow]::IsZoomed($handle)) { exit 0 }
  }
  Start-Sleep -Milliseconds 500
}
exit 1
`;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  child.once('exit', cancel);
  const combinedSignal = AbortSignal.any([signal, controller.signal]);
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  execFile(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    windowsHide: true, signal: combinedSignal, timeout: 130_000,
  }, error => {
    child.removeListener('exit', cancel);
    if (error && !combinedSignal.aborted) console.warn('No se pudo maximizar la ventana de Minecraft:', error.message);
  });
}