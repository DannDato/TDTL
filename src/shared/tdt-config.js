export const defaultTdtApiBase = 'https://tdt.dannprod.com/api';

export function isTdtHttpUrl(url) {
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  return url.protocol === 'https:' || (url.protocol === 'http:' && loopback);
}

function parseUrl(value, name) {
  const url = new URL(value.trim());
  if (!isTdtHttpUrl(url) || url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} debe ser una URL HTTPS o HTTP local, sin credenciales ni parámetros.`);
  }
  return url;
}

export function parseTdtApiBase(value = defaultTdtApiBase) {
  return parseUrl(value, 'VITE_TDT_API_BASE_URL');
}

export function getTdtWebsite(apiBase, website) {
  return website ? parseUrl(website, 'VITE_TDT_WEBSITE_URL').origin : apiBase.origin;
}
