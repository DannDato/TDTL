import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { sendAuthPage, sendAuthResult } from './tdt-web-auth-page.js';

const callbackPath = '/tdtl-auth';
const lifetime = 5 * 60_000;

export async function authorizeInBrowser({ website, open, exchange, signal }) {
  signal.throwIfAborted();
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000, connectionsCheckingInterval: 1000 });
  let timer;
  let received = false;

  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const host = new URL(origin).host;
    const browserUrl = new URL('/launcher-auth', website);
    browserUrl.search = new URLSearchParams({ state, challenge, port: String(server.address().port) });

    return await new Promise((resolve, reject) => {
      function cancel() { reject(signal.reason); }

      server.once('close', () => signal.removeEventListener('abort', cancel));
      server.on('error', reject);
      signal.addEventListener('abort', cancel, { once: true });
      if (signal.aborted) return cancel();
      timer = setTimeout(() => reject(new Error('La solicitud de acceso caducó. Vuelve a intentarlo.')), lifetime);

      server.on('request', async (request, response) => {
        const url = URL.canParse(request.url, origin) ? new URL(request.url, origin) : null;
        const [code, duplicateCode] = url?.searchParams.getAll('code') ?? [];
        const [returnedState, duplicateState] = url?.searchParams.getAll('state') ?? [];
        const valid = request.method === 'GET' && request.headers.host === host &&
          url?.origin === origin && url.pathname === callbackPath && duplicateCode === undefined &&
          duplicateState === undefined && /^[\w-]{43}$/.test(code ?? '') &&
          /^[\w-]{43}$/.test(returnedState ?? '') && timingSafeEqual(Buffer.from(state), Buffer.from(returnedState));

        if (!valid || received || signal.aborted) {
          sendAuthPage(response, 400, 'error');
          return;
        }

        received = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        try {
          const result = await exchange({ code, verifier });
          sendAuthResult(response, website, result.needsVerification ? 'verification' : 'success');
          resolve(result);
        } catch (error) {
          sendAuthResult(response, website, 'error');
          reject(error);
        }
      });

      Promise.resolve().then(() => open(browserUrl.href)).catch(reject);
    });
  } finally {
    clearTimeout(timer);
    server.close();
  }
}
