import { app, BrowserWindow, Notification, Menu, Tray, dialog, ipcMain, nativeImage, net, protocol, screen, shell } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdirSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { detectGraphicsVendor, graphicsVendorForProfile } from '../../src/shared/graphics-modes.js';
import { getTdtWebsite, parseTdtApiBase } from '../../src/shared/tdt-config.js';
import { createTdtAuth } from '../account/tdt-auth.js';
import { createSupportView } from './tdt-support-view.js';
import { createSessionEvents } from '../account/tdt-session-events.js';
import { createSessionStore } from '../account/tdt-session-store.js';
import { authorizeInBrowser } from '../account/tdt-web-auth.js';
import { createScreenshotArchive } from './tdt-screenshots.js';
import { createInstallation } from '../install/tdt-installation.js';
import { locateInstallation } from '../install/tdt-installation-location.js';
import { maxGameMemoryGiB, openLauncherPreferences } from './tdt-launcher-preferences.js';

protocol.registerSchemesAsPrivileged([{ scheme: 'tdt-captura', privileges: { standard: true, secure: true } }]);

const envPath = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);

const apiUrl = parseTdtApiBase(process.env.VITE_TDT_API_BASE_URL);
const apiBase = apiUrl.href.replace(/\/+$/, '');
const website = getTdtWebsite(apiUrl, process.env.VITE_TDT_WEBSITE_URL);
const devUrl = 'http://localhost:5175';
const builtPage = new URL('../../dist/index.html', import.meta.url);
const loadBuilt = app.isPackaged || process.argv.includes('--built');
const icon = fileURLToPath(new URL(app.isPackaged ? '../../dist/img/tdtl-icon.png' : '../../public/img/tdtl-icon.png', import.meta.url));

const windowsAppId = app.isPackaged ? 'com.dannprod.tdtl' : 'com.dannprod.tdtl.dev';
if (process.platform === 'win32') app.setAppUserModelId(windowsAppId);

// Keep the existing profile and session when changing the visible product name.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const userData = join(app.getPath('appData'), 'TDTL');
  mkdirSync(userData, { recursive: true });
  app.setPath('userData', userData);
}
app.setName('TDT');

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

const ticketNotifications = new Set();

function showTicketReply(ticketId) {
  if (process.platform !== 'win32' || !Notification.isSupported()) return;
  const win = BrowserWindow.getAllWindows().find(window => (window.isMinimized() || !window.isVisible()) && isLauncherUrl(window.webContents.getURL()));
  const token = getSupportToken();
  if (!win || !token) return;

  const notice = new Notification({
    title: 'TDT',
    body: 'Respondieron a tu ticket. Haz clic para abrir la conversación.',
  });
  const release = () => ticketNotifications.delete(notice);
  ticketNotifications.add(notice);
  notice.once('close', release);
  notice.once('failed', release);
  notice.once('click', () => {
    release();
    if (win.isDestroyed() || getSupportToken() !== token || !isLauncherUrl(win.webContents.getURL())) return;
    showLauncherWindow(win);
    win.webContents.send('launcher:support:conversation', ticketId);
  });
  notice.show();
}

const watchSession = createSessionEvents(apiUrl, () => auth.getUser(true, true), event => {
  if (event !== 'tickets-read') supportView.refreshTickets();
  for (const win of BrowserWindow.getAllWindows()) {
    if (isLauncherUrl(win.webContents.getURL())) win.webContents.send('launcher:tickets:changed');
  }
}, showTicketReply);
const { requestAuthenticated, getSupportToken, ...auth } = createTdtAuth(
  requestTdt,
  createSessionStore(apiBase),
  (exchange, signal) => authorizeInBrowser({ website, open: (url) => shell.openExternal(url), exchange, signal }),
  {
    watchSession,
    onUserChanged: user => {
      if (user?.status !== 'ACTIVE') installation?.stopGame();
      if (!user) {
        for (const notice of ticketNotifications) notice.close();
        ticketNotifications.clear();
      }
      for (const win of BrowserWindow.getAllWindows()) {
        if (isLauncherUrl(win.webContents.getURL())) win.webContents.send('launcher:auth:changed', user);
      }
    },
  },
);

const titleBarHeight = process.platform === 'win32' ? 32 : 0;
const supportView = createSupportView(website, getSupportToken, titleBarHeight);

let installation;
let screenshots;
let screenshotTimer;
let gameAccessTimer;
let preferences;
let managedWindow;
let tray;
let quitting = false;
let quitAfterGame = false;
let logoutInProgress = false;
let logoutAttempt = 0;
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
  const query = new URLSearchParams({ format: '3' });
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
  lockFancyMenu: loadBuilt,
  fetchPackage: (url, options) => net.fetch(url, options),
  beforeRemove: profile => screenshots.collect(profile, { immediate: true }),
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
      if (!quitting) applyGameWindowAction(status.phase);
    } catch (error) {
      console.warn('No se pudo cambiar la ventana del launcher:', error.message);
    }
    if (installation.isGameActive()) {
      gameAccessTimer ??= setInterval(() => {
        void auth.getUser(true).then(user => {
          if (user?.status !== 'ACTIVE') installation.stopGame();
        }).catch(() => {});
      }, 4000).unref();
    } else {
      clearInterval(gameAccessTimer);
      gameAccessTimer = undefined;
    }
    if (status.phase === 'running' && !screenshotTimer) {
      screenshotTimer = setInterval(() => collectScreenshots(), 2500);
      screenshotTimer.unref();
    }
    if (!installation.isGameActive() && screenshotTimer) {
      clearInterval(screenshotTimer);
      screenshotTimer = undefined;
      void collectScreenshots(true).finally(quitWhenIdle);
    } else {
      quitWhenIdle();
    }
  },
});

function collectScreenshots(immediate = false) {
  return screenshots.collect(undefined, { immediate }).catch(error => {
    console.warn('No se pudieron archivar todas las capturas:', error.message);
  });
}

function isLauncherUrl(address) {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  url.hash = '';
  return loadBuilt ? url.href === builtPage.href : url.origin === devUrl;
}

function handleLauncherCall(channel, handler, withWindow = false) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || !isLauncherUrl(frame.url)) {
      throw new Error('Origen de la solicitud inválido.');
    }
    return withWindow ? handler(BrowserWindow.fromWebContents(event.sender), ...args) : handler(...args);
  });
}

handleLauncherCall('launcher:restart', restartLauncher);
handleLauncherCall('launcher:close', closeLauncher);
handleLauncherCall('launcher:support:open', supportView.open, true);
handleLauncherCall('launcher:support:close', supportView.close, true);
handleLauncherCall('launcher:tickets:unread', async () => {
  if (!getSupportToken()) return 0;
  const { count } = await requestAuthenticated('/user/tickets/unread-count');
  return Number(count) || 0;
});

for (const [action, handler] of Object.entries(auth)) {
  handleLauncherCall(`launcher:auth:${action}`, action === 'logout' ? async (closeGame) => {
    if (logoutInProgress) throw new Error('TDT ya está cerrando la sesión.');
    if (installation.isGameActive() && closeGame !== true) {
      throw new Error('Confirma el cierre de Minecraft para cerrar sesión.');
    }
    logoutInProgress = true;
    logoutAttempt += 1;
    try {
      await installation.stopGameAndWait();
      await installation.cancel();
      return await handler();
    } finally {
      logoutInProgress = false;
    }
  } : handler);
}

async function requireActiveAccount() {
  const user = await auth.getUser(true);
  if (!user) throw new Error('Inicia sesión en TierraDeTodos para continuar.');
  if (user.status !== 'ACTIVE') throw new Error('Tu cuenta debe estar activa para continuar.');
  return user;
}

handleLauncherCall('launcher:installation:sync', async (profile) => {
  await requireActiveAccount();
  return installation.start(profile);
});
handleLauncherCall('launcher:installation:repair', async (profile) => {
  await requireActiveAccount();
  return installation.repair(profile);
});
handleLauncherCall('launcher:installation:inspect', (profile, refresh) => installation.inspect(profile, refresh === true));
handleLauncherCall('launcher:captures:list', async () => {
  await screenshots.collect();
  return screenshots.list();
});
handleLauncherCall('launcher:captures:save', async (win, id) => {
  if (!win || typeof id !== 'string') throw new Error('Captura inválida.');
  const source = await screenshots.resolveImage(id);
  if (!source) throw new Error('La captura ya no está disponible.');

  const timestamp = new Date(Number(id.split('-')[1])).toISOString().slice(0, 19).replaceAll(':', '-');
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Guardar captura',
    defaultPath: join(app.getPath('downloads'), 'TDT-' + timestamp + '.png'),
    filters: [{ name: 'Imagen PNG', extensions: ['png'] }],
  });
  if (!canceled && filePath) await copyFile(source, filePath);
}, true);
handleLauncherCall('launcher:installation:details', (profile) => installation.details(profile));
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
handleLauncherCall('launcher:preferences:get', (checkPublication = true) => settingsWithHardware(checkPublication === true));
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
  if (logoutInProgress) throw new Error('TDT está cerrando la sesión.');
  const attempt = logoutAttempt;
  await requireActiveAccount();
  if (logoutInProgress || attempt !== logoutAttempt) throw new Error('La sesión cambió. Vuelve a iniciar sesión para jugar.');
  if (quitting) throw new Error('TDT se está cerrando.');
  return installation.play(profile, preferences.get(), (signal) => requestAuthenticated('/launcher/game-identity', signal, {}));
});

function applyGameWindowAction(phase) {
  if (phase === 'running') {
    const { launcherAction, restoreLauncher } = preferences.get();
    const [win] = BrowserWindow.getAllWindows();
    if (!win || launcherAction === 'keep') return;
    managedWindow = restoreLauncher ? { win, launcherAction } : null;
    if (launcherAction === 'minimize') win.minimize();
    else if (tray) win.hide();
    else win.close();
  } else if (managedWindow && (phase === 'idle' || phase === 'error')) {
    const { win, launcherAction } = managedWindow;
    managedWindow = null;
    if (launcherAction === 'close') {
      if (!win.isDestroyed()) showLauncherWindow(win);
      else if (BrowserWindow.getAllWindows().length === 0) showLauncherWindow();
    } else if (!win.isDestroyed() && win.isMinimized()) {
      win.restore();
    }
  }
}

function showLauncherWindow(win = BrowserWindow.getAllWindows()[0]) {
  if (!win) {
    if (installation) createWindow().catch(console.error);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function restartLauncher() {
  if (installation?.isGameActive()) throw new Error('Cierra Minecraft antes de reiniciar TDT.');
  if (installation?.isInstalling()) throw new Error('Espera a que termine la operación de instalación.');
  app.relaunch();
  app.quit();
}

function closeLauncher() {
  if (installation?.isInstalling()) throw new Error('Espera a que termine la operación de instalación.');
  app.quit();
}

function createLauncherTray() {
  tray = new Tray(icon);
  tray.setToolTip('TDT');
  tray.on('click', () => showLauncherWindow());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir TDT', click: () => showLauncherWindow() },
    {
      label: 'Reiniciar TDT',
      click: () => {
        try {
          restartLauncher();
        } catch (error) {
          void dialog.showMessageBox({ type: 'info', title: 'TDT', message: error.message });
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Cerrar TDT',
      click: () => {
        try {
          closeLauncher();
        } catch (error) {
          void dialog.showMessageBox({ type: 'info', title: 'TDT', message: error.message });
        }
      },
    },
  ]));
}


const createWindow = () => {
  const workArea = screen.getPrimaryDisplay().workArea;
  const width = Math.round(workArea.width * 0.70);
  const height = Math.round(workArea.height * 0.89);
  const win = new BrowserWindow({
    width,
    height,
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    ...(titleBarHeight ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#0f0f0f', symbolColor: '#edf3fc', height: titleBarHeight },
    } : {}),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url))
    },
    icon: process.platform === 'win32' ? nativeImage.createFromPath(icon).resize({ width: 48, height: 48 }) : icon,
  })
  if (process.platform === 'win32' && app.isPackaged) {
    const executable = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    win.setAppDetails({
      appId: windowsAppId,
      appIconPath: join(process.resourcesPath, 'tdt-icon.ico'),
      relaunchCommand: '"' + executable + '"',
      relaunchDisplayName: 'TDT',
    });
  }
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
  win.on('session-end', () => installation?.stopGame());
  win.on('close', event => {
    if (!tray || quitting) return;
    event.preventDefault();
    managedWindow = null;
    win.hide();
  });
  // win.removeMenu();
  if (loadBuilt) {
    return win.loadFile(fileURLToPath(builtPage))
  }
  return win.loadURL(devUrl)

}

//ejecutamos la ventana cuando esté listo
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => showLauncherWindow());
  app.whenReady().then(async () => {
    const scope = createHash('sha256').update(apiBase).digest('hex').slice(0, 16);
    const userData = app.getPath('userData');
    const root = await locateInstallation(userData, scope);
    preferences = await openLauncherPreferences(join(userData, 'launcher-settings.json'));
    screenshots = createScreenshotArchive(root, () => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (isLauncherUrl(win.webContents.getURL())) win.webContents.send('launcher:captures:changed');
      }
    });
    protocol.handle('tdt-captura', async request => {
      const url = new URL(request.url);
      if (url.hostname !== 'galeria') return new Response(null, { status: 404 });
      const path = await screenshots.resolveImage(url.pathname.slice(1)).catch(() => null);
      if (!path) return new Response(null, { status: 404 });
      return net.fetch(pathToFileURL(path).href);
    });
    installation = createInstallationService(root);
    void collectScreenshots();
    if (process.platform === 'win32') createLauncherTray();
    await createWindow();
    app.on('activate', () => {
      showLauncherWindow();
    })
  }).catch((error) => {
    console.error('No se pudo preparar el almacenamiento de TDT:', error);
    dialog.showErrorBox('TDT', 'No se pudo preparar el almacenamiento del juego. Ejecuta el instalador de TDT y vuelve a abrir el launcher.');
    app.quit();
  })
} else {
  app.quit();
}

//_______________EVENTOS___________________

function quitWhenIdle() {
  if (quitAfterGame && !installation?.isGameActive()) {
    quitAfterGame = false;
    app.quit();
    return;
  }
  if (!tray && process.platform !== 'darwin' && BrowserWindow.getAllWindows().length === 0 && !installation?.isGameActive()) {
    app.quit();
  }
}

// Conserva el bloqueo de instancia de Electron mientras la partida siga abierta.
app.on('window-all-closed', quitWhenIdle);
app.on('before-quit', (event) => {
  quitting = true;
  if (installation?.isGameActive()) {
    event.preventDefault();
    if (quitAfterGame) return;
    quitAfterGame = true;
    installation.stopGame();
  }
});

