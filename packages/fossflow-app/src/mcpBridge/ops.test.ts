import test from 'node:test';
import assert from 'node:assert/strict';
import { runTool, OpError, ModelLike } from './ops';

const base = (): ModelLike => ({
  title: 't',
  icons: [
    { id: 'server', name: 'Server', collection: 'isoflow' },
    { id: 'user', name: 'User', collection: 'isoflow' },
    { id: 'aws-s3', name: 'Simple Storage Service', collection: 'aws' }
  ],
  colors: [{ id: 'blue', value: '#00f' }],
  items: [],
  views: []
});

const run = (m: ModelLike, tool: string, args: any) => runTool(m, tool, args);

test('add, connect, layout, delete', () => {
  let m = base();
  let r = run(m, 'add_items', {
    items: [
      { name: 'web', icon: 'server', x: 0, y: 0 },
      { name: 'db', icon: 'host', x: 5, y: 5 },
      { name: 'bob', icon: 'person', x: 9, y: 9 }
    ]
  });
  m = r.model;
  assert.equal(m.views[0].items.length, 3);
  assert.equal(m.items[1].icon, 'server'); // "host" resolved by synonym
  assert.equal(m.items[2].icon, 'user');
  r = run(m, 'connect_items', {
    connectors: [{ from: 'bob', to: 'web', label: 'https', color: 'blue' }, { from: 'web', to: 'db' }]
  });
  m = r.model;
  assert.equal(m.views[0].connectors.length, 2);
  m = run(m, 'auto_layout', {}).model;
  const t = (n: string) => m.views[0].items.find((i: any) => i.id === m.items.find((x) => x.name === n)!.id).tile;
  assert.deepEqual([t('bob').y, t('web').y, t('db').y], [0, 3, 6]);
  const state: any = run(m, 'get_state', {}).result;
  assert.equal(state.connectors.length, 2);
  m = run(m, 'delete_elements', { ids: [t && m.items.find((x) => x.name === 'web')!.id] }).model;
  assert.equal(m.views[0].connectors.length, 0);
  assert.equal(m.views[0].items.length, 2);
});

test('errors are explicit and the input is not mutated', () => {
  const m = base();
  const before = JSON.stringify(m);
  assert.throws(() => run(m, 'add_items', { items: [{ icon: 'zzzz', x: 0, y: 0 }] }), OpError);
  const m2 = run(m, 'add_items', { items: [{ name: 'a', icon: 'server', x: 1, y: 1 }] }).model;
  assert.throws(() => run(m2, 'add_items', { items: [{ name: 'b', icon: 'server', x: 1, y: 1 }] }), /occupied/);
  assert.throws(() => run(m2, 'connect_items', { connectors: [{ from: 'a', to: 'nope' }] }), /No item/);
  assert.throws(() => run(m2, 'add_rectangles', { rectangles: [{ x1: 0, y1: 0, x2: 1, y2: 1, color: 'pink' }] }), /Unknown color/);
  assert.equal(JSON.stringify(m), before);
});

test('search needs every word to match', () => {
  const r: any = run(base(), 'search_icons', { query: 'storage service' }).result;
  assert.equal(r.icons[0].id, 'aws-s3');
  assert.equal((run(base(), 'search_icons', { query: 'storage banana' }).result as any).icons.length, 0);
});

test('import_icon adds a usable imported icon and replaces by id', () => {
  const url = 'data:image/svg+xml;base64,PHN2Zy8+';
  let m = run(base(), 'import_icon', { id: 'imported-x-flat', name: 'Acme (flat)', dataUrl: url, isometric: false }).model;
  assert.equal(m.icons.at(-1).collection, 'imported');
  assert.equal(m.icons.at(-1).isIsometric, false);
  m = run(m, 'import_icon', { id: 'imported-x-flat', name: 'Acme (flat)', dataUrl: url, isometric: true }).model;
  assert.equal(m.icons.filter((i) => i.id === 'imported-x-flat').length, 1);
  assert.equal(m.icons.at(-1).isIsometric, true);
  m = run(m, 'add_items', { items: [{ name: 'a', icon: 'Acme (flat)', x: 0, y: 0 }] }).model;
  assert.equal(m.items[0].icon, 'imported-x-flat');
  assert.throws(() => run(base(), 'import_icon', { id: 'i', name: 'n', dataUrl: 'javascript:alert(1)' }), /data url/);
});
