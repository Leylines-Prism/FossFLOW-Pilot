#!/usr/bin/env node
// Builds the "SaaS and self-hosted logos" icon pack.
//
// Each logo from the Homarr dashboard-icons catalog (Apache-2.0) is fetched
// and set on an isometric slab, saved as a standalone SVG. Nothing is
// committed: the output is generated on your machine and git-ignored, so the
// repository does not redistribute third-party logos. Logos stay the property
// of their owners.
//
//   node scripts/build-saas-pack.mjs [--limit N]
//
// ICON_SOURCE overrides the catalog base URL (default: jsDelivr).
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = (
  process.env.ICON_SOURCE || 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons'
).replace(/\/$/, '');
const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '../packages/fossflow-app/public/icon-packs/saas'
);
const MAX_LOGO_BYTES = 150_000;
const limitArg = process.argv.indexOf('--limit');
const LIMIT = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;

const slab = (logoSvg) => {
  const b64 = Buffer.from(logoSvg).toString('base64');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">` +
    `<polygon points="26.8,140 200,240 200,268 26.8,168" fill="#c9ced6"/>` +
    `<polygon points="200,240 373.2,140 373.2,168 200,268" fill="#aab1bc"/>` +
    `<polygon points="200,40 373.2,140 200,240 26.8,140" fill="#f4f6f9" stroke="#d5dae1" stroke-width="2"/>` +
    `<g transform="matrix(1.247 0.72 -1.247 0.72 200 68)">` +
    `<image href="data:image/svg+xml;base64,${b64}" width="100" height="100" preserveAspectRatio="xMidYMid meet"/>` +
    `</g></svg>`
  );
};

const pretty = (slug) =>
  slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const get = async (url, as = 'text') => {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url);
      if (r.ok) return as === 'json' ? r.json() : r.text();
      if (r.status === 404) return null;
    } catch {
      /* retry */
    }
    await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
  }
  return null;
};

const tree = await get(`${SOURCE}/tree.json`, 'json');
if (!tree?.svg) throw new Error(`Could not read ${SOURCE}/tree.json`);

const all = new Set(tree.svg.map((f) => f.replace(/\.svg$/, '')));
// Keep the default variant of each logo; -light and -dark are skipped when a
// plain version exists.
const slugs = [...all]
  .filter((s) => !(/-(light|dark)$/.test(s) && all.has(s.replace(/-(light|dark)$/, ''))))
  .sort()
  .slice(0, LIMIT);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const icons = [];
let skipped = 0;
let next = 0;
const worker = async () => {
  while (next < slugs.length) {
    const slug = slugs[next++];
    const svg = await get(`${SOURCE}/svg/${slug}.svg`);
    if (!svg || svg.length > MAX_LOGO_BYTES || !svg.includes('<svg')) {
      skipped++;
      continue;
    }
    await writeFile(join(OUT, `${slug}.svg`), slab(svg));
    icons.push({ id: `saas-${slug}`, name: pretty(slug), file: `${slug}.svg` });
  }
};
await Promise.all(Array.from({ length: 16 }, worker));

icons.sort((a, b) => a.name.localeCompare(b.name));
await writeFile(join(OUT, 'index.json'), JSON.stringify({ id: 'saas', name: 'SaaS and self-hosted logos', icons }));
await writeFile(
  join(OUT, 'ATTRIBUTION.txt'),
  'Logos come from the Homarr dashboard-icons catalog (Apache-2.0), https://github.com/homarr-labs/dashboard-icons.\n' +
    'All logos remain the property of their respective owners.\n'
);
console.log(`Pack built: ${icons.length} logos, ${skipped} skipped, in ${OUT}`);
