import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { readFile, readdir, stat } from 'node:fs/promises';
import { extname, join, basename } from 'node:path';

// Two public logo catalogs are searched by name, in this order:
//  - Homarr dashboard-icons (Apache-2.0)
//  - selfh.st/icons (CC BY 4.0)
// Logos remain the property of their owners. They are fetched on demand, only
// when the agent asks for one.
const HOMARR = (process.env.FOSSFLOW_HOMARR_CDN || 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons').replace(/\/$/, '');
const SELFHST = (process.env.FOSSFLOW_SELFHST_CDN || 'https://cdn.jsdelivr.net/gh/selfhst/icons').replace(/\/$/, '');
const MAX_BYTES = 600_000;
const TIMEOUT_MS = 15_000;

export interface LogoEntry {
  source: 'homarr' | 'selfhst';
  slug: string;
  name: string;
  search: string;
  url: string;
}

const tokens = (s: string): string[] =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);

const pretty = (slug: string) =>
  slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// Pure matching, kept apart from the network so it can be tested.
export const matchLogos = (catalog: LogoEntry[], query: string, limit = 5): LogoEntry[] => {
  const q = tokens(query);
  if (!q.length) return [];
  const joined = q.join(' ');
  const scored: Array<[number, LogoEntry]> = [];
  for (const entry of catalog) {
    const hay = tokens(entry.search).join(' ');
    const slugHay = tokens(entry.slug).join(' ');
    let score = 0;
    if (hay === joined || slugHay === joined) score = 100;
    else if (hay.startsWith(joined) || slugHay.startsWith(joined)) score = 60;
    else if (q.every((t) => hay.includes(t))) score = 30;
    if (score) {
      // Shorter names first among equals, and the first source wins ties.
      scored.push([score - Math.min(hay.length, 29) / 100 - (entry.source === 'selfhst' ? 0.5 : 0), entry]);
    }
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, e]) => e);
};

const fetchJson = async (url: string): Promise<any> => {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
};

let cache: { at: number; entries: LogoEntry[] } | null = null;

export const loadCatalog = async (): Promise<LogoEntry[]> => {
  if (cache && Date.now() - cache.at < 3_600_000) return cache.entries;
  const [tree, index] = await Promise.all([
    fetchJson(`${HOMARR}/tree.json`).catch(() => null),
    fetchJson(`${SELFHST}/index.json`).catch(() => null)
  ]);
  if (!tree && !index) {
    throw new Error('Could not reach the logo catalogs. Check the network, or pass a url to import_logo.');
  }
  const entries: LogoEntry[] = [];
  const homarr = new Set<string>();
  for (const file of (tree?.svg || []) as string[]) {
    const slug = file.replace(/\.svg$/, '');
    if (/-(light|dark)$/.test(slug)) continue;
    homarr.add(slug);
    entries.push({ source: 'homarr', slug, name: pretty(slug), search: slug, url: `${HOMARR}/svg/${slug}.svg` });
  }
  for (const e of (index || []) as any[]) {
    if (e.SVG !== 'Yes' || homarr.has(e.Reference)) continue;
    entries.push({
      source: 'selfhst',
      slug: e.Reference,
      name: e.Name,
      search: `${e.Name} ${e.Tags || ''}`,
      url: `${SELFHST}/svg/${e.Reference}.svg`
    });
  }
  cache = { at: Date.now(), entries };
  return entries;
};

const isPrivate = (ip: string): boolean => {
  if (ip.includes(':')) {
    const l = ip.toLowerCase();
    return l === '::1' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
};

// Downloads one image and returns it as a data URL. Only public https hosts
// are allowed for a url given by the agent.
export const fetchImage = async (url: string, trusted = false): Promise<string> => {
  const u = new URL(url);
  if (!trusted) {
    if (u.protocol !== 'https:') throw new Error('Only https urls are accepted.');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    if (addrs.some((a) => isPrivate(a.address))) {
      throw new Error('This url points to a private address.');
    }
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: trusted ? 'follow' : 'error' });
  if (!res.ok) throw new Error(`The image could not be downloaded (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error('The image is too large (limit 600 KB).');
  const head = buf.subarray(0, 300).toString('utf8').toLowerCase();
  let type = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (head.includes('<svg')) type = 'image/svg+xml';
  else if (!/^image\/(png|webp|jpeg|gif)$/.test(type)) {
    throw new Error('The url does not point to an SVG, PNG, WebP or JPEG image.');
  }
  return `data:${type};base64,${buf.toString('base64')}`;
};

export const logoSlug = (e: LogoEntry) => `${e.source}-${e.slug}`;

const LOCAL_TYPES: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif'
};

// Reads one image file from the machine running the MCP server and returns it
// as a data URL. Only image extensions are accepted, and the content is checked.
export const readLocalImage = async (file: string): Promise<string> => {
  const type = LOCAL_TYPES[extname(file).toLowerCase()];
  if (!type) throw new Error('Only .svg, .png, .webp, .jpg and .gif files can be imported.');
  const info = await stat(file);
  if (!info.isFile()) throw new Error('The path is not a file.');
  if (info.size > MAX_BYTES) throw new Error(`${basename(file)} is too large (limit 600 KB).`);
  const buf = await readFile(file);
  const head = buf.subarray(0, 300).toString('utf8').toLowerCase();
  const isSvg = head.includes('<svg');
  if (type === 'image/svg+xml' && !isSvg) throw new Error(`${basename(file)} is not an SVG file.`);
  if (type !== 'image/svg+xml' && isSvg) throw new Error(`${basename(file)} does not match its extension.`);
  return `data:${type};base64,${buf.toString('base64')}`;
};

// Lists the importable image files of a folder (not recursive), sorted by name.
export const listLocalImages = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && LOCAL_TYPES[extname(e.name).toLowerCase()])
    .map((e) => join(dir, e.name))
    .sort();
};
