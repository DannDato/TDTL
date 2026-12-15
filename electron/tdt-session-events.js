export function createSessionEvents(apiUrl, refresh, onTickets, onReply) {
  const url = new URL(apiUrl.href.replace(/\/+$/, '') + '/launcher/session-events');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  let token;
  let socket;
  let reconnect;
  let delay = 1000;
  let pending = false;
  let refreshing = false;

  async function updateSession() {
    pending = true;
    if (refreshing) return;
    refreshing = true;
    try {
      while (pending && token) {
        pending = false;
        await refresh().catch(() => {});
      }
    } finally {
      refreshing = false;
    }
  }

  function connect() {
    const connection = new WebSocket(url);
    socket = connection;
    connection.addEventListener('open', () => {
      if (connection === socket) connection.send(token);
    });
    connection.addEventListener('message', ({ data }) => {
      if (connection !== socket) return;
      if (data === 'ready') delay = 1000;
      if (data === 'ready' || data === 'refresh') void updateSession();
      if (data === 'ready' || data === 'tickets-changed' || data === 'tickets-read') onTickets(data);
      if (typeof data === 'string' && data.startsWith('{')) {
        let event;
        try { event = JSON.parse(data); } catch { return; }
        if (event.type === 'ticket-reply' && Number.isSafeInteger(event.ticketId) && event.ticketId > 0) {
          onReply(event.ticketId);
        }
      }
    });
    connection.addEventListener('close', ({ code }) => {
      if (connection !== socket) return;
      socket = undefined;
      if (code === 4001) void updateSession();
      if (!token) return;
      reconnect = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    });
  }

  return (nextToken) => {
    if (nextToken === token) return;
    token = nextToken;
    clearTimeout(reconnect);
    const previous = socket;
    socket = undefined;
    previous?.close();
    delay = 1000;
    if (token) connect();
  };
}
