import test from 'node:test';
import assert from 'node:assert/strict';
import { matchLogos, LogoEntry } from './logos.js';

const e = (source: 'homarr' | 'selfhst', slug: string, name: string, tags = ''): LogoEntry => ({
  source, slug, name, search: `${name} ${tags}`, url: `https://x/${slug}.svg`
});
const cat = [
  e('homarr', 'appsheet', 'Appsheet'),
  e('selfhst', 'appsheet', 'AppSheet'),
  e('homarr', 'app-store', 'App Store'),
  e('selfhst', 'actual-budget', 'Actual Budget', 'Finance'),
  e('homarr', 'synology-dsm', 'Synology Dsm')
];

test('exact name wins and Homarr wins ties', () => {
  const r = matchLogos(cat, 'AppSheet');
  assert.equal(r[0].source, 'homarr');
  assert.equal(r[0].slug, 'appsheet');
});
test('tags and partial words match', () => {
  assert.equal(matchLogos(cat, 'actual')[0].slug, 'actual-budget');
  assert.equal(matchLogos(cat, 'finance')[0].slug, 'actual-budget');
  assert.equal(matchLogos(cat, 'synology')[0].slug, 'synology-dsm');
});
test('no match gives nothing', () => {
  assert.deepEqual(matchLogos(cat, 'zzzz'), []);
});

test('readLocalImage reads images and refuses other files', async () => {
  const { mkdtemp, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { readLocalImage, listLocalImages } = await import('./logos.js');
  const dir = await mkdtemp(join(tmpdir(), 'fossflow-'));
  await writeFile(join(dir, 'a.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  await writeFile(join(dir, 'b.txt'), 'secret');
  await writeFile(join(dir, 'c.png'), '<svg></svg>');
  assert.match(await readLocalImage(join(dir, 'a.svg')), /^data:image\/svg\+xml;base64,/);
  await assert.rejects(readLocalImage(join(dir, 'b.txt')));
  await assert.rejects(readLocalImage(join(dir, 'c.png')));
  assert.deepEqual((await listLocalImages(dir)).map((f) => f.split(/[\\/]/).pop()), ['a.svg', 'c.png']);
});
