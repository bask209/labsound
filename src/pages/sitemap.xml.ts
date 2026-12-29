import type { APIRoute } from 'astro';
import { LIVE_ROUTES, LOCALES, pathFor } from '../lib/i18n';

/** Localized sitemap with reciprocal hreflang alternates (spec 04, AC-25). */
export const GET: APIRoute = ({ site }) => {
  const base = site!;
  // My Results shows what this device stored: empty for a search engine.
  const urls = [...LIVE_ROUTES].filter((id) => id !== 'results').flatMap((id) => LOCALES.map((l) => {
    const alts = LOCALES.map((a) => `<xhtml:link rel="alternate" hreflang="${a}" href="${new URL(pathFor(id, a), base).href}"/>`).join('');
    return `<url><loc>${new URL(pathFor(id, l), base).href}</loc>${alts}<xhtml:link rel="alternate" hreflang="x-default" href="${new URL(pathFor(id, 'en'), base).href}"/></url>`;
  }));
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`, { headers: { 'Content-Type': 'application/xml' } });
};
