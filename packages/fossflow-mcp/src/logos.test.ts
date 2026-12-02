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
