import { getTdtWebsite, parseTdtApiBase } from './tdt-config.js';

export const tdtApiOrigin = parseTdtApiBase(import.meta.env.VITE_TDT_API_BASE_URL).origin;
export const tdtWebsite = getTdtWebsite(new URL(tdtApiOrigin), import.meta.env.VITE_TDT_WEBSITE_URL);
