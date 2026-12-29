// Exact classic script bodies. Astro emits these runtimes after bundling.
const classicScripts = new Map([
  ['b2dfc7da8a032affc78ca067822575309038f116762c0c9c9546858506bf5e33', []], // Base.astro: theme initializer, missing-part notice and early A/B press
  ['d41bc35562ebdd0082db4b878540e2dbb783155269935b8c40918858a524b362', ['astro']], // client:load
  ['d0eee207acebf71d2be97e9e5982130bd579abec9608602816f732b0119b63d4', ['astro']], // client:visible
  ['c4a060819d9cb03e4ba78b50afd8b338b51309973535fe2081e77fad41d0dbe6', ['astro', '@babel/helpers']], // island runtime
]);

const rawText = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);

function* htmlScripts(html) {
  // Scan tags so comments, raw text and angle brackets inside attributes
  // cannot be mistaken for script elements.
  const tags = /<!--[\s\S]*?-->|<([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi;
  for (let match; (match = tags.exec(html));) {
    const tag = match[1]?.toLowerCase();
    if (tag === 'plaintext') return;
    if (!rawText.has(tag)) continue;
    const end = new RegExp(`</${tag}(?=[\\t\\n\\f\\r />])[^>]*>`, 'gi');
    const start = end.lastIndex = tags.lastIndex;
    const close = end.exec(html);
    tags.lastIndex = close ? end.lastIndex : html.length;
    if (tag !== 'script') continue;

    const attrs = new Map();
    for (const [, name, double, single, unquoted] of match[2].matchAll(
      /([^\s/="'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
    )) {
      const key = name.toLowerCase();
      if (!attrs.has(key)) attrs.set(key, double ?? single ?? unquoted ?? '');
    }
    yield { attrs, body: html.slice(start, close?.index) };
  }
}

function jsonLdKind(route) {
  // Home.astro, Guide.astro, Teachers.astro and ExhibitShell.astro produce dynamic JSON-LD.
  if (/^\/(?:en|es)$/.test(route)) return 'WebSite';
  if (/^\/(?:en\/guides|es\/guias)\/[^/]+$/.test(route)) return 'Article';
  if (/^\/(?:en\/for-teachers|es\/para-docentes)$/.test(route)) return 'LearningResource';
  if (/^\/(?:en\/museum|es\/museo)\/[^/]+$/.test(route)) return 'LearningResource';
}

function validJsonLd(body, route) {
  const kind = jsonLdKind(route);
  if (!kind) return false;
  try {
    const json = JSON.parse(body);
    const entries = kind === 'WebSite' ? [json] : json;
    const types = kind === 'WebSite' ? [kind] : [kind, 'BreadcrumbList'];
    return Array.isArray(entries) && entries.length === types.length
      && entries.every((entry, i) => entry?.['@context'] === 'https://schema.org' && entry['@type'] === types[i])
      && new URL(entries[0].url).pathname === route
      && entries[0].inLanguage === route.split('/')[1]
      && (kind === 'WebSite' || (Array.isArray(entries[1].itemListElement)
        && entries[1].itemListElement.length === 2
        && entries[1].itemListElement.every((item, i) => item?.['@type'] === 'ListItem' && item.position === i + 1)
        && entries[1].itemListElement[1].item === entries[0].url));
  } catch {
    return false;
  }
}

export function checkHtmlScripts(html, file, { scripts, inlineChunks, accountForChunks, addRuntimePackage, sha256 }) {
  const origin = 'https://labsound.invalid';
  const route = `/${file.slice(0, -'.html'.length)}`;
  const seen = new Set();
  let jsonLd = false;
  for (const { attrs, body } of htmlScripts(html)) {
    const type = attrs.get('type')?.trim().toLowerCase() ?? '';
    if (attrs.has('src')) {
      const src = new URL(attrs.get('src'), `${origin}/${file}`);
      if (body.trim() || src.origin !== origin || !scripts.has(src.pathname.slice(1))) {
        throw new Error(`Unaccounted external script in ${file}: ${attrs.get('src')}`);
      }
      continue;
    }
    if (type === 'application/ld+json') {
      if (jsonLd || !validJsonLd(body, route)) throw new Error(`Unaccounted JSON-LD script in ${file}`);
      jsonLd = true;
      continue;
    }

    const hash = sha256(body);
    if (seen.has(hash)) throw new Error(`Duplicate inline script in ${file}: ${hash}`);
    seen.add(hash);
    if (type === '' && classicScripts.has(hash)) {
      for (const name of classicScripts.get(hash)) addRuntimePackage(name, name === '@babel/helpers');
    } else if (type === 'module' && inlineChunks.has(hash)) {
      accountForChunks(inlineChunks.get(hash), `inline module in ${file}`);
    } else {
      throw new Error(`Unaccounted inline script in ${file} (${type || 'classic'}): ${hash}`);
    }
  }
}
