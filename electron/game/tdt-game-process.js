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
