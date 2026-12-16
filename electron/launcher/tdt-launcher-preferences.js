import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { totalmem } from 'node:os';
import { graphicsModes } from '../../src/shared/graphics-modes.js';
import { defaultLauncherPreferences, gameDisplayModes } from '../../src/shared/launcher-preferences.js';

const validGraphicsMode = value => typeof value === 'string' && Object.hasOwn(graphicsModes, value);
const launcherActions = ['keep', 'minimize', 'close'];
const validDisplayMode = value => typeof value === 'string' && Object.hasOwn(gameDisplayModes, value);
export const maxGameMemoryGiB = (total = totalmem()) => Math.min(24, Math.max(0, Math.floor(total / 1024 ** 3) - 2));
const validMemory = (value, limit) => value === null || (Number.isInteger(value) && value >= 2 && value <= limit);

export async function openLauncherPreferences(file) {
  let saved;
  try {
    saved = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) {
      console.warn('No se pudieron leer los ajustes de TDT:', error.message);
    }
  }
  let current = {
    launcherAction: launcherActions.includes(saved?.launcherAction) ? saved.launcherAction : defaultLauncherPreferences.launcherAction,
    displayMode: validDisplayMode(saved?.displayMode) ? saved.displayMode : defaultLauncherPreferences.displayMode,
    restoreLauncher: typeof saved?.restoreLauncher === 'boolean' ? saved.restoreLauncher : defaultLauncherPreferences.restoreLauncher,
    memoryGiB: validMemory(saved?.memoryGiB, maxGameMemoryGiB()) ? saved.memoryGiB : defaultLauncherPreferences.memoryGiB,
    graphicsMode: validGraphicsMode(saved?.graphicsMode) ? saved.graphicsMode : defaultLauncherPreferences.graphicsMode,
  };
  let pending = Promise.resolve();

  async function save(next) {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(temporary, JSON.stringify(next), { flag: 'wx' });
      await rename(temporary, file);
      current = next;
      return current;
    } finally {
      await rm(temporary, { force: true });
    }
  }

  return {
    get: () => current,
    set(input) {
      const { launcherAction, displayMode, restoreLauncher, memoryGiB = null, graphicsMode = current.graphicsMode } = input ?? {};
      if (!launcherActions.includes(launcherAction) || !validDisplayMode(displayMode) || typeof restoreLauncher !== 'boolean' ||
          !validMemory(memoryGiB, maxGameMemoryGiB()) || !validGraphicsMode(graphicsMode)) {
        throw new Error('Los ajustes del launcher no son válidos.');
      }
      const job = pending.then(() => save({ launcherAction, displayMode, restoreLauncher, memoryGiB, graphicsMode }));
      pending = job.catch(() => {});
      return job;
    },
  };
}
