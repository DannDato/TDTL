import { app, safeStorage } from 'electron';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export function createSessionStore(apiBase) {
  const path = () => join(app.getPath('userData'), 'tdt-session.enc');

  return {
    async read() {
      try {
        const encrypted = await readFile(path());
        const { result } = await safeStorage.decryptStringAsync(encrypted);
        const stored = JSON.parse(result);
        return stored.apiBase === apiBase ? stored.session : null;
      } catch (error) {
        if (error.code !== 'ENOENT') console.warn('No se pudo leer la sesión guardada de TDT.');
        return null;
      }
    },
    async save(session) {
      if (!await safeStorage.isAsyncEncryptionAvailable()) return;
      const file = path();
      const temporary = `${file}.${randomUUID()}.tmp`;
      const encrypted = await safeStorage.encryptStringAsync(JSON.stringify({ apiBase, session }));
      try {
        await writeFile(temporary, encrypted, { mode: 0o600 });
        await rename(temporary, file);
      } finally {
        await rm(temporary, { force: true });
      }
    },
    clear: () => rm(path(), { force: true }),
  };
}
