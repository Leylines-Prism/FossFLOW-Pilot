// Pure diagram operations used by the MCP bridge.
// Every function takes a model and returns a new model plus a result for the
// MCP client. Nothing here touches React, the DOM or the network, so it can be
// tested on its own.

export interface Coords {
  x: number;
  y: number;
}

export interface ModelLike {
  title?: string;
  icons: any[];
  colors: any[];
  items: any[];
  views: any[];
  [key: string]: any;
}

export interface OpOutcome {
  model: ModelLike;
  result: unknown;
}

export class OpError extends Error {}

const newId = (): string => {
  const c: any = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

// ---------------------------------------------------------------- icons

// Extra search words per icon id fragment. Small on purpose: icon packs bring
// their own labels, this only bridges everyday vocabulary.
const SYNONYMS: Record<string, string[]> = {
  server: ['host', 'machine', 'node', 'vm'],
  user: ['person', 'people', 'client', 'actor'],
  cloud: ['internet', 'saas'],
  storage: ['disk', 'volume', 'nas', 'san'],
  database: ['db', 'sql', 'datastore'],
  router: ['gateway', 'routing'],
  switch: ['lan', 'network switch'],
  firewall: ['security', 'waf'],
  laptop: ['notebook', 'computer', 'pc'],
  desktop: ['workstation', 'pc', 'computer'],
  mobile: ['phone', 'smartphone'],
  loadbalancer: ['load balancer', 'lb']
};

const tokens = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean);

export interface IconHit {
  id: string;
  name: string;
  collection?: string;
  score: number;
}

export const searchIcons = (
  icons: any[],
  query: string,
  limit = 15
): IconHit[] => {
  const q = tokens(query);
  if (!q.length) return [];
  const hits: IconHit[] = [];
  for (const icon of icons) {
    const hay = tokens(`${icon.name || ''} ${icon.id || ''}`);
    const hayStr = hay.join(' ');
    const syn: string[] = [];
    for (const [key, words] of Object.entries(SYNONYMS)) {
      if (hayStr.includes(key)) syn.push(...words.flatMap(tokens));
    }
    const coll = tokens(icon.collection || '');
    let score = 0;
    for (const t of q) {
      if (hay.includes(t)) score += 10;
      else if (hay.some((h) => h.startsWith(t) || t.startsWith(h))) score += 6;
      else if (hayStr.includes(t)) score += 4;
      else if (syn.includes(t)) score += 3;
      else if (coll.includes(t)) score += 1;
      else score -= 100; // every word of the query must match something
    }
    if (score > 0) {
      hits.push({
        id: icon.id,
        name: icon.name,
        collection: icon.collection,
        score
      });
    }
  }
  return hits
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
};

const resolveIcon = (model: ModelLike, ref: string): string => {
  const exact = model.icons.find((i) => i.id === ref);
  if (exact) return exact.id;
  const byName = model.icons.find(
    (i) => (i.name || '').toLowerCase() === ref.toLowerCase()
  );
  if (byName) return byName.id;
  const hit = searchIcons(model.icons, ref, 1)[0];
  if (hit) return hit.id;
  throw new OpError(
    `No icon matches "${ref}". Use search_icons to find an icon id.`
  );
};

// ---------------------------------------------------------------- helpers

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

const getView = (model: ModelLike) => {
  if (!model.views.length) {
    model.views.push({
      id: newId(),
      name: 'View 1',
      items: [],
      connectors: [],
      rectangles: [],
      textBoxes: []
    });
  }
  const v = model.views[0];
  v.items = v.items || [];
  v.connectors = v.connectors || [];
  v.rectangles = v.rectangles || [];
  v.textBoxes = v.textBoxes || [];
  return v;
};

const resolveItem = (model: ModelLike, ref: string): any => {
  const view = getView(model);
  const placed = new Set(view.items.map((i: any) => i.id));
  const byId = model.items.find((i) => i.id === ref && placed.has(i.id));
  if (byId) return byId;
  const matches = model.items.filter(
    (i) => placed.has(i.id) && (i.name || '').toLowerCase() === ref.toLowerCase()
  );
  if (matches.length === 1) return matches[0];
  if (matches.length > 1)
    throw new OpError(`"${ref}" is ambiguous (${matches.length} items). Use an id.`);
  throw new OpError(`No item with id or name "${ref}".`);
};

const tileOf = (model: ModelLike, itemId: string): Coords | undefined =>
  getView(model).items.find((i: any) => i.id === itemId)?.tile;

const colorId = (model: ModelLike, ref?: string): string | undefined => {
  if (!ref) return undefined;
  if (model.colors.some((c) => c.id === ref)) return ref;
  const byValue = model.colors.find(
    (c) => (c.value || '').toLowerCase() === ref.toLowerCase()
  );
  if (byValue) return byValue.id;
  throw new OpError(
    `Unknown color "${ref}". Available: ${model.colors.map((c) => c.id).join(', ')}`
  );
};

const need = <T>(v: T | undefined, msg: string): T => {
  if (v === undefined || v === null) throw new OpError(msg);
  return v;
};

const occupied = (model: ModelLike, x: number, y: number): boolean =>
  getView(model).items.some((i: any) => i.tile.x === x && i.tile.y === y);

// ---------------------------------------------------------------- tools

type Args = Record<string, any>;
type Tool = (model: ModelLike, args: Args) => OpOutcome;

const summary = (model: ModelLike) => {
  const view = getView(model);
  return {
    title: model.title,
    items: view.items.map((vi: any) => {
      const it = model.items.find((i) => i.id === vi.id) || {};
      return {
        id: vi.id,
        name: it.name,
        icon: it.icon,
        description: it.description || undefined,
        x: vi.tile.x,
        y: vi.tile.y
      };
    }),
    connectors: view.connectors.map((c: any) => ({
      id: c.id,
      from: c.anchors?.[0]?.ref?.item,
      to: c.anchors?.[c.anchors.length - 1]?.ref?.item,
      label: c.labels?.[0]?.text || c.description || undefined,
      style: c.style,
      color: c.color
    })),
    rectangles: view.rectangles.map((r: any) => ({
      id: r.id,
      x1: r.from.x,
      y1: r.from.y,
      x2: r.to.x,
      y2: r.to.y,
      color: r.color
    })),
    texts: view.textBoxes.map((t: any) => ({
      id: t.id,
      text: t.content,
      x: t.tile.x,
      y: t.tile.y
    })),
    colors: model.colors.map((c) => c.id)
  };
};

const addItems: Tool = (model, args) => {
  const next = clone(model);
  const view = getView(next);
  const list: Args[] = need(args.items, 'items is required');
  const created: any[] = [];
  for (const spec of list) {
    const icon = resolveIcon(next, need(spec.icon, 'Each item needs an icon'));
    let x = Math.round(need(spec.x, 'Each item needs x'));
    const y = Math.round(need(spec.y, 'Each item needs y'));
    if (occupied(next, x, y)) {
      throw new OpError(`Tile (${x}, ${y}) is already occupied.`);
    }
    const id = newId();
    next.items.push({
      id,
      name: spec.name ?? '',
      description: spec.description ?? '',
      icon
    });
    view.items.push({ id, tile: { x, y } });
    created.push({ id, name: spec.name, icon, x, y });
  }
  return { model: next, result: { created } };
};

const connectItems: Tool = (model, args) => {
  const next = clone(model);
  const view = getView(next);
  const list: Args[] = need(args.connectors, 'connectors is required');
  const created: any[] = [];
  for (const spec of list) {
    const from = resolveItem(next, need(spec.from, 'Each connector needs from'));
    const to = resolveItem(next, need(spec.to, 'Each connector needs to'));
    if (from.id === to.id) throw new OpError('A connector needs two different items.');
    const id = newId();
    const connector: any = {
      id,
      anchors: [
        { id: newId(), ref: { item: from.id } },
        { id: newId(), ref: { item: to.id } }
      ]
    };
    if (spec.label) {
      connector.labels = [{ id: newId(), text: spec.label, position: 50 }];
    }
    if (spec.style) connector.style = spec.style;
    if (spec.color) connector.color = colorId(next, spec.color);
    if (spec.arrow !== undefined) connector.showArrow = !!spec.arrow;
    view.connectors.push(connector);
    created.push({ id, from: from.id, to: to.id });
  }
  return { model: next, result: { created } };
};

const addRectangles: Tool = (model, args) => {
  const next = clone(model);
  const view = getView(next);
  const created: any[] = [];
  for (const r of need<Args[]>(args.rectangles, 'rectangles is required')) {
    const id = newId();
    const rect: any = {
      id,
      from: { x: Math.round(r.x1), y: Math.round(r.y1) },
      to: { x: Math.round(r.x2), y: Math.round(r.y2) }
    };
    const c = colorId(next, r.color);
    if (c) rect.color = c;
    view.rectangles.push(rect);
    created.push({ id });
  }
  return { model: next, result: { created } };
};

const addText: Tool = (model, args) => {
  const next = clone(model);
  const view = getView(next);
  const created: any[] = [];
  for (const t of need<Args[]>(args.texts, 'texts is required')) {
    const id = newId();
    const box: any = {
      id,
      tile: { x: Math.round(t.x), y: Math.round(t.y) },
      content: String(need(t.text, 'Each text needs text')).slice(0, 100)
    };
    if (t.fontSize) box.fontSize = t.fontSize;
    view.textBoxes.push(box);
    created.push({ id });
  }
  return { model: next, result: { created } };
};

const moveItems: Tool = (model, args) => {
  const next = clone(model);
  const view = getView(next);
  for (const m of need<Args[]>(args.moves, 'moves is required')) {
    const item = resolveItem(next, m.id);
    const x = Math.round(m.x);
    const y = Math.round(m.y);
    const other = view.items.find(
      (i: any) => i.id !== item.id && i.tile.x === x && i.tile.y === y
    );
    if (other) throw new OpError(`Tile (${x}, ${y}) is already occupied.`);
    view.items.find((i: any) => i.id === item.id).tile = { x, y };
  }
  return { model: next, result: { moved: args.moves.length } };
};

const updateItems: Tool = (model, args) => {
  const next = clone(model);
  for (const u of need<Args[]>(args.updates, 'updates is required')) {
    const item = resolveItem(next, u.id);
    const target = next.items.find((i) => i.id === item.id);
    if (u.name !== undefined) target.name = u.name;
    if (u.description !== undefined) target.description = u.description;
    if (u.icon !== undefined) target.icon = resolveIcon(next, u.icon);
  }
  return { model: next, result: { updated: args.updates.length } };
};

const deleteElements: Tool = (model, args) => {
  const next = clone(model);
  const view = getView(next);
  const ids = new Set<string>(need<string[]>(args.ids, 'ids is required'));
  let removed = 0;
  const count = (before: number, after: number) => {
    removed += before - after;
  };
  // Deleting an item also removes the connectors attached to it.
  const itemIds = new Set(view.items.filter((i: any) => ids.has(i.id)).map((i: any) => i.id));
  let n = view.items.length;
  view.items = view.items.filter((i: any) => !ids.has(i.id));
  count(n, view.items.length);
  next.items = next.items.filter((i) => !itemIds.has(i.id));
  n = view.connectors.length;
  view.connectors = view.connectors.filter(
    (c: any) =>
      !ids.has(c.id) &&
      !c.anchors.some((a: any) => a.ref?.item && itemIds.has(a.ref.item))
  );
  count(n, view.connectors.length);
  n = view.rectangles.length;
  view.rectangles = view.rectangles.filter((r: any) => !ids.has(r.id));
  count(n, view.rectangles.length);
  n = view.textBoxes.length;
  view.textBoxes = view.textBoxes.filter((t: any) => !ids.has(t.id));
  count(n, view.textBoxes.length);
  return { model: next, result: { removed } };
};

// Layered layout: items are layered by their distance from the sources of the
// connector graph and spread on a grid. Items without connectors go in a row
// below. Rectangles and texts stay where they are.
const autoLayout: Tool = (model, args) => {
  const next = clone(model);
  const view = getView(next);
  const spacing = Math.max(2, Math.round(args.spacing ?? 3));
  const horizontal = args.direction === 'horizontal';
  const ids: string[] = view.items.map((i: any) => i.id);
  const out = new Map<string, string[]>();
  const indeg = new Map<string, number>();
  ids.forEach((id) => {
    out.set(id, []);
    indeg.set(id, 0);
  });
  for (const c of view.connectors) {
    const a = c.anchors?.[0]?.ref?.item;
    const b = c.anchors?.[c.anchors.length - 1]?.ref?.item;
    if (a && b && out.has(a) && out.has(b)) {
      out.get(a)!.push(b);
      indeg.set(b, indeg.get(b)! + 1);
    }
  }
  const connected = ids.filter(
    (id) => out.get(id)!.length || indeg.get(id)! > 0
  );
  const layer = new Map<string, number>();
  let frontier = connected.filter((id) => indeg.get(id) === 0);
  if (!frontier.length && connected.length) frontier = [connected[0]];
  frontier.forEach((id) => layer.set(id, 0));
  // Breadth first; the visit cap keeps cycles from looping forever.
  let guard = 0;
  while (frontier.length && guard++ < ids.length * ids.length + 1) {
    const nextFrontier: string[] = [];
    for (const id of frontier) {
      for (const t of out.get(id)!) {
        const l = layer.get(id)! + 1;
        if (l <= ids.length && (layer.get(t) ?? -1) < l && l < ids.length) {
          layer.set(t, l);
          nextFrontier.push(t);
        }
      }
    }
    frontier = nextFrontier;
  }
  connected.forEach((id) => {
    if (!layer.has(id)) layer.set(id, 0);
  });
  const columns = new Map<number, string[]>();
  connected.forEach((id) => {
    const l = layer.get(id)!;
    columns.set(l, [...(columns.get(l) || []), id]);
  });
  const place = (id: string, l: number, k: number) => {
    const tile = horizontal
      ? { x: l * spacing, y: k * spacing }
      : { x: k * spacing, y: l * spacing };
    view.items.find((i: any) => i.id === id).tile = tile;
  };
  let maxLayer = -1;
  [...columns.entries()].forEach(([l, col]) => {
    maxLayer = Math.max(maxLayer, l);
    col.forEach((id, k) => place(id, l, k));
  });
  ids
    .filter((id) => !connected.includes(id))
    .forEach((id, k) => place(id, maxLayer + 2, k));
  return { model: next, result: { laidOut: ids.length } };
};

// Adds an image to the icon list the way the Import Icons button does: as an
// "imported" icon that travels with the diagram. Re-importing the same id
// replaces the image.
const importIcon: Tool = (model, args) => {
  const next = clone(model);
  const dataUrl = String(need(args.dataUrl, 'dataUrl is required'));
  if (!/^data:image\/(svg\+xml|png|webp|jpeg|gif);base64,/.test(dataUrl)) {
    throw new OpError('The icon must be an SVG, PNG, WebP, JPEG or GIF data url.');
  }
  const id = String(need(args.id, 'id is required'));
  const icon = {
    id,
    name: String(need(args.name, 'name is required')).slice(0, 100),
    url: dataUrl,
    collection: 'imported',
    isIsometric: !!args.isometric
  };
  const at = next.icons.findIndex((i) => i.id === id);
  if (at >= 0) next.icons[at] = icon;
  else next.icons.push(icon);
  return {
    model: next,
    result: { id: icon.id, name: icon.name, isometric: icon.isIsometric, replaced: at >= 0 }
  };
};

const clearDiagram: Tool = (model) => {
  const next = clone(model);
  const view = getView(next);
  view.items = [];
  view.connectors = [];
  view.rectangles = [];
  view.textBoxes = [];
  next.items = [];
  return { model: next, result: { cleared: true } };
};

const readOnly =
  (fn: (model: ModelLike, args: Args) => unknown): Tool =>
  (model, args) => ({ model, result: fn(model, args) });

export const TOOLS: Record<string, { run: Tool; mutates: boolean }> = {
  get_state: { run: readOnly((m) => summary(clone(m))), mutates: false },
  search_icons: {
    run: readOnly((m, a) => ({
      icons: searchIcons(m.icons, String(a.query || ''), a.limit ?? 15).map(
        ({ id, name, collection }) => ({ id, name, collection })
      )
    })),
    mutates: false
  },
  export_diagram: { run: readOnly((m) => clone(m)), mutates: false },
  add_items: { run: addItems, mutates: true },
  connect_items: { run: connectItems, mutates: true },
  add_rectangles: { run: addRectangles, mutates: true },
  add_text: { run: addText, mutates: true },
  move_items: { run: moveItems, mutates: true },
  update_items: { run: updateItems, mutates: true },
  delete_elements: { run: deleteElements, mutates: true },
  auto_layout: { run: autoLayout, mutates: true },
  import_icon: { run: importIcon, mutates: true },
  clear_diagram: { run: clearDiagram, mutates: true }
};

export const runTool = (
  model: ModelLike,
  name: string,
  args: Args
): OpOutcome & { mutates: boolean } => {
  const tool = TOOLS[name];
  if (!tool) throw new OpError(`Unknown tool "${name}".`);
  return { ...tool.run(model, args || {}), mutates: tool.mutates };
};
