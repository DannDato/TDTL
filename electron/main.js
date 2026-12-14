import { app, BrowserWindow, clipboard, dialog, ipcMain, net, screen, shell } from 'electron';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { detectGraphicsVendor, graphicsVendorForProfile } from '../src/graphics-modes.js';
import { getTdtWebsite, parseTdtApiBase } from '../src/tdt-config.js';
import { createTdtAuth } from './tdt-auth.js';
import { createSessionStore } from './tdt-session-store.js';
import { authorizeInBrowser } from './tdt-web-auth.js';
import { createInstallation } from './tdt-installation.js';
import { locateInstallation } from './tdt-installation-location.js';
import { maxGameMemoryGiB, openLauncherPreferences } from './tdt-launcher-preferences.js';

const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);

const apiUrl = parseTdtApiBase(process.env.VITE_TDT_API_BASE_URL);
const apiBase = apiUrl.href.replace(/\/+$/, '');
const website = getTdtWebsite(apiUrl, process.env.VITE_TDT_WEBSITE_URL);
const devUrl = 'http://localhost:5175';
const builtPage = new URL('../dist/index.html', import.meta.url);
const loadBuilt = app.isPackaged || process.argv.includes('--built');
const icon = fileURLToPath(new URL(app.isPackaged ? '../dist/img/tdtl-icon.png' : '../public/img/tdtl-icon.png', import.meta.url));

if (process.platform === 'win32') app.setAppUserModelId('com.dannprod.tdtl');

async function requestTdt(path, { headers, json, signal } = {}) {
  const timeout = AbortSignal.timeout(10000);
  const response = await net.fetch(`${apiBase}${path}`, {
    method: json ? 'POST' : 'GET',
    headers: json ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: json ? JSON.stringify(json) : undefined,
    cache: 'no-store',
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(typeof data?.message === 'string' ? data.message : `La API de TierraDeTodos respondió con ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return data;
}

ipcMain.handle('launcher:home-settings', async () => {
  const data = await requestTdt('/system/public-settings?keys=features.home');
  return data?.config?.['features.home']?.showSections === true;
});

ipcMain.handle('launcher:home-news', () => requestTdt('/home/news'));

const { requestAuthenticated, ...auth } = createTdtAuth(requestTdt, createSessionStore(apiBase), (exchange, signal) =>
  authorizeInBrowser({ website, open: (url) => shell.openExternal(url), exchange, signal }));

let installation;
let preferences;
let managedWindow;
let graphicsDetection;
const publishedGraphics = new Map();
app.on('gpu-info-update', () => { graphicsDetection = undefined; });
function graphicsVendor() {
  graphicsDetection ??= Promise.race([
    app.getGPUInfo('basic').then(detectGraphicsVendor).catch(() => null),
    new Promise(resolve => setTimeout(resolve, 1500, null).unref()),
  ]);
  return graphicsDetection;
}
async function getGameManifest(profile, signal) {
  const mode = preferences.get().graphicsMode;
  const detected = profile === 'calidad' && mode === 'auto' ? await graphicsVendor() : null;
  const vendor = graphicsVendorForProfile(profile, mode, detected);
  const query = new URLSearchParams({ format: '2' });
  if (vendor) query.set('gpu', vendor);
  const key = vendor ?? 'generic';
  try {
    const manifest = await requestAuthenticated('/launcher/game-versions/' + profile + '/manifest?' + query, signal);
    if (profile === 'calidad' && manifest?.profile === profile && manifest.modpack?.url) {
      publishedGraphics.set(key, vendor && manifest.graphicsVariant === vendor ? vendor : 'generic');
    }
    return manifest;
  } catch (error) {
    if (profile === 'calidad' && !signal?.aborted) {
      if (error.status === 404) publishedGraphics.set(key, 'unavailable');
      else publishedGraphics.delete(key);
    }
    throw error;
  }
}
const createInstallationService = (root) => createInstallation({
  root,
  apiOrigin: apiUrl.origin,
  getManifest: getGameManifest,
  fetchPackage: (url, options) => net.fetch(url, options),
  onChange: (status) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (isLauncherUrl(win.webContents.getURL())) win.webContents.send('launcher:installation:status', status);
    }
  },
  onGameChange: (status) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (isLauncherUrl(win.webContents.getURL())) win.webContents.send('launcher:game:status', status);
    }
    try {
      applyGameWindowAction(status.phase);
    } catch (error) {
      console.warn('No se pudo cambiar la ventana del launcher:', error.message);
    }
    quitWhenIdle();
  },
});

function isLauncherUrl(address) {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  url.hash = '';
  return loadBuilt ? url.href === builtPage.href : url.origin === devUrl;
}

function handleLauncherCall(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || !isLauncherUrl(frame.url)) {
      throw new Error('Origen de la solicitud inválido.');
    }
    return handler(...args);
  });
}

for (const [action, handler] of Object.entries(auth)) {
  handleLauncherCall(`launcher:auth:${action}`, action === 'logout' ? async () => {
    await installation.cancel();
    return handler();
  } : handler);
}

handleLauncherCall('launcher:installation:sync', (profile) => installation.start(profile));
handleLauncherCall('launcher:installation:repair', (profile) => installation.repair(profile));
handleLauncherCall('launcher:installation:inspect', (profile, refresh) => installation.inspect(profile, refresh === true));
handleLauncherCall('launcher:installation:list', () => installation.list());
handleLauncherCall('launcher:installation:remove', (profile) => installation.remove(profile));
handleLauncherCall('launcher:game:get-status', () => installation.getGameStatus());
async function settingsWithHardware(checkPublication = false) {
  const current = preferences.get();
  const detectedGraphics = await graphicsVendor();
  const key = graphicsVendorForProfile('calidad', current.graphicsMode, detectedGraphics) ?? 'generic';
  if (checkPublication && !publishedGraphics.has(key)) {
    await getGameManifest('calidad', AbortSignal.timeout(3500)).catch(() => {});
  }
  return { ...current, maxMemoryGiB: maxGameMemoryGiB(), detectedGraphics, publishedGraphics: publishedGraphics.get(key) ?? null };
}
handleLauncherCall('launcher:preferences:get', () => settingsWithHardware(true));
handleLauncherCall('launcher:preferences:set', async value => {
  const previous = preferences.get().graphicsMode;
  if (value?.graphicsMode !== undefined && value.graphicsMode !== previous) installation.ensureGraphicsChangeAllowed();
  const next = await preferences.set(value);
  if (next.graphicsMode !== previous) installation.refreshGraphics().catch(error =>
    console.warn('No se pudo actualizar la variante gráfica:', error.message));
  return settingsWithHardware(next.graphicsMode !== previous);
});
handleLauncherCall('launcher:credential:get', () => requestAuthenticated('/user/credential'));
handleLauncherCall('launcher:progress:get', async () => {
  const resources = {
    stats: '/user/progress/stats',
    achievements: '/user/progress/achievements',
  };
  const results = await Promise.allSettled(Object.values(resources).map(path => requestAuthenticated(path)));
  return Object.fromEntries(Object.keys(resources).map((resource, index) => {
    const result = results[index];
    return [resource, result.status === 'fulfilled' ? result.value : null];
  }));
});
handleLauncherCall('launcher:game:play', async (profile) => {
  const user = await auth.getUser();
  if (!user) throw new Error('Inicia sesión en TierraDeTodos para jugar.');
  return installation.play(user.username, profile, preferences.get());
});

function applyGameWindowAction(phase) {
  if (phase === 'running') {
    const { launcherAction, restoreLauncher } = preferences.get();
    const [win] = BrowserWindow.getAllWindows();
    if (!win || launcherAction === 'keep') return;
    managedWindow = restoreLauncher ? { win, launcherAction } : null;
    if (launcherAction === 'minimize') win.minimize();
    else win.close();
  } else if (managedWindow && (phase === 'idle' || phase === 'error')) {
    const { win, launcherAction } = managedWindow;
    managedWindow = null;
    if (launcherAction === 'close') {
      if (BrowserWindow.getAllWindows().length === 0) createWindow().catch(console.error);
    } else if (!win.isDestroyed() && win.isMinimized()) {
      win.restore();
    }
  }
}

//creamos la ventana
const createWindow = () => {
  const workArea = screen.getPrimaryDisplay().workArea;
  const width = Math.round(workArea.width * 0.70);
  const height = Math.round(workArea.height * 0.85);
  const win = new BrowserWindow({
    width,
    height,
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url))
    },
    icon,
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (URL.canParse(url)) {
      const destination = new URL(url);
      if (destination.protocol === 'https:' || destination.origin === website) {
        shell.openExternal(destination.href).catch(console.error)
      }
    }
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!isLauncherUrl(url)) event.preventDefault();
  });
  win.removeMenu();
  if (loadBuilt) {
    return win.loadFile(fileURLToPath(builtPage))
  }
  return win.loadURL(devUrl)

}

//ejecutamos la ventana cuando esté listo
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) {
      if (installation) createWindow();
      return;
    }
    if (win.isMinimized()) win.restore();
    win.focus();
  })
  app.whenReady().then(async () => {
    const scope = createHash('sha256').update(apiBase).digest('hex').slice(0, 16);
    const userData = app.getPath('userData');
    const root = await locateInstallation(userData, scope);
    preferences = await openLauncherPreferences(join(userData, 'launcher-settings.json'));
    installation = createInstallationService(root);
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  }).catch((error) => {
    console.error('No se pudo preparar el almacenamiento de TDTL:', error);
    dialog.showErrorBox('TDTL', 'No se pudo preparar el almacenamiento del juego. Ejecuta el instalador de TDTL y vuelve a abrir el launcher.');
    app.quit();
  })
} else {
  app.quit();
}

//_______________EVENTOS___________________

function quitWhenIdle() {
  if (process.platform !== 'darwin' && BrowserWindow.getAllWindows().length === 0 && !installation?.isGameActive()) {
    app.quit();
  }
}

// Conserva el bloqueo de instancia de Electron mientras la partida siga abierta.
app.on('window-all-closed', quitWhenIdle);
app.on('before-quit', (event) => {
  if (installation?.isGameActive()) event.preventDefault();
});

