import { getTdtWebsite, parseTdtApiBase } from './tdt-config.js';

export const tdtApiOrigin = parseTdtApiBase(import.meta.env.VITE_TDT_API_BASE_URL).origin;
export const tdtWebsite = getTdtWebsite(new URL(tdtApiOrigin), import.meta.env.VITE_TDT_WEBSITE_URL);

export function publicTdtImageUrl(source) {
  if (typeof source !== "string" || !source.trim() || !URL.canParse(source, tdtApiOrigin)) return null;
  const url = new URL(source, tdtApiOrigin);
  return !url.username && !url.password && (url.protocol === "https:" || url.origin === tdtApiOrigin) ? url.href : null;
}
