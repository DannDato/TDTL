import { WebContentsView, session as electronSession, shell } from 'electron';
import { randomUUID } from 'node:crypto';

const routes = { faq: '/launcher/faq', tickets: '/launcher/tickets' };

function canAuthorize(url, method) {
  return (method === 'GET' && url.pathname === '/api/system/tickets/catalogs') ||
    ((method === 'GET' || method === 'POST') && /^\/api\/user\/tickets(?:\/\d+\/messages)?$/.test(url.pathname));
}

export function createSupportView(website, getToken, titleBarHeight) {
  let active;
  let isolatedSession;

  function close(window) {
    if (!active || active.window !== window) return;
    const { view, resize, onClosed } = active;
    active = undefined;
    window.removeListener('resize', resize);
    window.removeListener('closed', onClosed);
    if (!window.isDestroyed()) window.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  }

  async function open(window, page, ticketId) {
    if (!Object.hasOwn(routes, page)) throw new Error('Pantalla de ayuda inválida.');
    if (page === 'tickets' && !getToken()) throw new Error('Inicia sesión en Tierra de Todos para abrir Tickets.');
    if (active?.window !== window) {
      if (active) close(active.window);
      isolatedSession ??= electronSession.fromPartition('tdtl-support-' + randomUUID());
      isolatedSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      isolatedSession.setPermissionCheckHandler(() => false);
      const view = new WebContentsView({
        webPreferences: { session: isolatedSession, sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      const contents = view.webContents;
      const resize = () => {
        const { width, height } = window.getContentBounds();
        const top = titleBarHeight + 56;
        view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
      };
      const allowedNavigation = address => {
        if (!URL.canParse(address)) return false;
        const url = new URL(address);
        return url.origin === website && Object.values(routes).includes(url.pathname);
      };
      for (const event of ['will-navigate', 'will-redirect']) {
        contents.on(event, (event, address) => {
          if (!allowedNavigation(address)) event.preventDefault();
        });
      }
      contents.setWindowOpenHandler(({ url }) => {
        if (URL.canParse(url)) {
          const destination = new URL(url);
          if (destination.protocol === 'https:' || destination.origin === website) {
            shell.openExternal(destination.href).catch(console.error);
          }
        }
        return { action: 'deny' };
      });
      isolatedSession.webRequest.onBeforeSendHeaders((request, callback) => {
        const url = new URL(request.url);
        const token = active?.view === view && request.webContentsId === contents.id &&
          allowedNavigation(contents.getURL()) && url.origin === website &&
          canAuthorize(url, request.method) ? getToken() : null;
        const headers = request.requestHeaders;
        for (const name of Object.keys(headers)) {
          if (name.toLowerCase() === 'authorization') delete headers[name];
        }
        if (token) {
          headers.Authorization = 'Bearer ' + token;
          headers['Cache-Control'] = 'no-store';
        }
        callback({ requestHeaders: headers });
      });
      const onClosed = () => close(window);
      active = { window, view, resize, onClosed };
      window.on('resize', resize);
      window.once('closed', onClosed);
      window.contentView.addChildView(view);
      resize();
    }

    const current = active;
    try {
      const destination = new URL(routes[page], website);
      if (page === 'tickets' && Number.isSafeInteger(ticketId) && ticketId > 0) {
        destination.searchParams.set('ticket', String(ticketId));
      }
      await current.view.webContents.loadURL(destination.href);
    } catch (error) {
      if (active !== current || error.code === 'ERR_ABORTED') return;
      close(window);
      throw error;
    }
  }

  function refreshTickets() {
    if (!active) return;
    const contents = active.view.webContents;
    if (contents.isDestroyed() || new URL(contents.getURL() || 'about:blank').pathname !== routes.tickets) return;
    void contents.executeJavaScript("window.dispatchEvent(new Event('tdtl:tickets-changed'))").catch(() => {});
  }

  return { open, close, refreshTickets };
}
