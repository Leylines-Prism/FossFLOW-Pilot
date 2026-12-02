// Builds public/local-icons (ignored by git) from a folder of image files on
// this machine, so the icons show up in the icon panel at every start without
// being part of the repository. Usage:
//   node scripts/build-local-icons.mjs <folder> [flat]
// Icons are isometric by default, pass "flat" for flat logos.
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [src, mode] = process.argv.slice(2);
if (!src) {
  console.error('Usage: node scripts/build-local-icons.mjs <folder> [flat]');
  process.exit(1);
}
const out = resolve(fileURLToPath(new URL('.', import.meta.url)), '../public/local-icons');
const exts = new Set(['.svg', '.png', '.webp', '.jpg', '.jpeg', '.gif']);
const files = readdirSync(src)
  .filter((f) => exts.has(extname(f).toLowerCase()) && statSync(join(src, f)).isFile() && statSync(join(src, f)).size <= 600_000)
  .sort();
if (!files.length) {
  console.error('No image files found in', src);
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const icons = files.map((f) => {
  copyFileSync(join(src, f), join(out, f));
  const name = basename(f, extname(f));
  return { id: `local-${slug(name)}`, name, file: f, isIsometric: mode !== 'flat' };
});
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ icons }, null, 2));
console.log(`${icons.length} icons written to ${out}`);
