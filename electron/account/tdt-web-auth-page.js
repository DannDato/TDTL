import { createHash } from 'node:crypto';

const styles = `
  * { box-sizing: border-box }
  :root { color-scheme: dark; font: 16px system-ui, sans-serif; background: #111; color: #f5f1e5 }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px;
    background: radial-gradient(ellipse at 50% 0, #292416 0%, #141414 65%) }
  main { width: min(100%, 460px); padding: clamp(24px, 6vw, 48px); border-radius: 22px;
    border: 1px solid #ffffff19; border-top: 3px solid var(--accent); background: #1d1d1d;
    box-shadow: 0 22px 68px #0007 }
  .brand { color: #f6c754; font-size: .8rem; font-weight: 700; letter-spacing: .1em; text-transform: uppercase }
  .icon { width: 52px; height: 52px; margin: 24px 0 14px; display: grid; place-items: center;
    border: 1px solid color-mix(in srgb, var(--accent) 42%, transparent); border-radius: 14px;
    color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, #1d1d1d); font-size: 1.65rem }
  h1 { font-size: clamp(1.55rem, 6vw, 2.15rem); letter-spacing: -.035em; line-height: 1.12; margin: 0 }
  p { margin: 12px 0 0; line-height: 1.5; color: #cecbc3 }
  .success { --accent: #61c89c }
  .verification { --accent: #f6c754 }
  .error { --accent: #fa9290 }
`;
const cleanAddress = 'history.replaceState(null, "", location.pathname);';
const hash = (value) => createHash('sha256').update(value).digest('base64');
const policy = `default-src 'none'; style-src 'sha256-${hash(styles)}'; script-src 'sha256-${hash(cleanAddress)}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

const content = {
  error: ['!', 'No se pudo continuar', 'Regresa al launcher para iniciar una nueva solicitud.'],
};

export function sendAuthPage(response, status, variant) {
  const [icon, title, message] = content[variant];
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': policy,
    'X-Content-Type-Options': 'nosniff',
    Connection: 'close',
  });
  response.end(`<!doctype html>
<html lang="es">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · TierraDeTodos</title>
<style>${styles}</style>
<main class="${variant}">
  <span class="brand">TierraDeTodos Launcher</span>
  <span class="icon" aria-hidden="true">${icon}</span>
  <h1>${title}</h1>
  <p>${message}</p>
</main>
<script>${cleanAddress}</script>
</html>`);
}

export function sendAuthResult(response, website, status) {
  const result = new URL('/launcher-auth/resultado', website);
  result.searchParams.set('estado', status);
  response.writeHead(303, {
    Location: result.href,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    Connection: 'close',
  });
  response.end();
}
