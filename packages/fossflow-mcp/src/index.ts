#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { Relay } from './relay.js';
import { basename, extname } from 'node:path';
import { fetchImage, listLocalImages, loadCatalog, matchLogos, readLocalImage } from './logos.js';

const port = Number(process.env.FOSSFLOW_MCP_PORT || 3333);
const appUrl = process.env.FOSSFLOW_APP_URL || 'http://localhost:3000';
const relay = new Relay({ port, token: process.env.FOSSFLOW_MCP_TOKEN });
const boundPort = await relay.listen();

const connectUrl = `${appUrl.replace(/\/$/, '')}/?mcpPort=${boundPort}&mcpToken=${relay.token}`;
// stdout belongs to the MCP protocol, so everything human goes to stderr.
console.error(`FossFLOW MCP relay on 127.0.0.1:${boundPort}`);
console.error(`Open this URL to connect a tab: ${connectUrl}`);

const server = new McpServer({ name: 'fossflow-pilot', version: '0.1.0' });

const text = (v: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(v, null, 2) }]
});
const fail = (e: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: (e as Error).message }]
});
const forward = (tool: string) => async (args: unknown) => {
  try {
    return text(await relay.call(tool, args));
  } catch (e) {
    return fail(e);
  }
};

const xy = { x: z.number().int(), y: z.number().int() };

server.registerTool(
  'connection_info',
  {
    description:
      'Tells whether a FossFLOW tab is connected and gives the URL to open to connect one.',
    inputSchema: {}
  },
  async () => text({ connected: relay.connected, url: connectUrl })
);

server.registerTool(
  'get_state',
  {
    description:
      'Lists everything on the canvas: items with id, name, icon and tile, connectors, rectangles and texts. The isometric grid uses integer tiles; x grows to the right-down, y to the left-down.',
    inputSchema: {}
  },
  forward('get_state')
);

server.registerTool(
  'search_icons',
  {
    description:
      'Fuzzy search in the loaded icon catalog by name and synonyms. Every word of the query must match. Returns icon ids to use in add_items.',
    inputSchema: { query: z.string(), limit: z.number().int().min(1).max(50).optional() }
  },
  forward('search_icons')
);

server.registerTool(
  'add_items',
  {
    description:
      'Places items on the grid in one batch. icon accepts an icon id, an exact name, or a search phrase (best match is used). To use a logo that is not in the icon list, call import_logo first. One item per tile.',
    inputSchema: {
      items: z
        .array(
          z.object({
            name: z.string().max(100),
            icon: z.string(),
            description: z.string().max(1000).optional(),
            ...xy
          })
        )
        .min(1)
    }
  },
  forward('add_items')
);

server.registerTool(
  'connect_items',
  {
    description:
      'Connects pairs of placed items, given by id or exact name, in one batch.',
    inputSchema: {
      connectors: z
        .array(
          z.object({
            from: z.string(),
            to: z.string(),
            label: z.string().max(1000).optional(),
            style: z.enum(['SOLID', 'DOTTED', 'DASHED']).optional(),
            color: z.string().optional(),
            arrow: z.boolean().optional()
          })
        )
        .min(1)
    }
  },
  forward('connect_items')
);

server.registerTool(
  'import_logo',
  {
    description:
      'Adds a brand or product logo to the editor, like the Import Icons button, then returns the icon id to use in add_items. The logo is looked up by name in the public Homarr dashboard-icons and selfh.st catalogs, or read from a local image file (path, on the machine running this server) or downloaded from an https url you give (SVG, PNG, WebP or JPEG, 600 KB max). The catalogs only hold open source and self-hosted apps. For any cloud or SaaS product (or when no logo matches), search the web for its official logo, preferably an SVG from the vendor brand or press page, and pass that image address as url. Last resort when no image address can be found: pass the product website as domain to import its icon (low resolution). view "iso" treats it as an isometric 3D icon, "flat" (default) keeps the logo flat, as for logos and UI elements.',
    inputSchema: {
      name: z.string().min(1).max(80),
      view: z.enum(['iso', 'flat']).optional(),
      url: z.string().url().optional(),
      path: z.string().min(1).optional(),
      domain: z
        .string()
        .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i)
        .optional()
    }
  },
  async ({ name, view, url, path, domain }) => {
    try {
      const mode = view === 'iso' ? 'iso' : 'flat';
      let dataUrl: string;
      let slug: string;
      let label = name;
      let source = 'url';
      let sourceUrl = url || '';
      let others: string[] = [];
      if (path) {
        dataUrl = await readLocalImage(path);
        slug = `file-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        source = 'file';
        sourceUrl = path;
      } else if (url || domain) {
        dataUrl = await fetchImage(
          url || `https://www.google.com/s2/favicons?domain=${domain}&sz=256`,
          !url
        );
        slug = `${url ? 'url' : 'domain'}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        source = url ? 'url' : 'favicon';
        sourceUrl = url || `https://www.google.com/s2/favicons?domain=${domain}`;
      } else {
        const matches = matchLogos(await loadCatalog(), name);
        if (!matches.length) {
          throw new Error(
            `No logo matches "${name}" in the catalogs (they only hold open source and self-hosted apps). Search the web for its official logo and pass the image address as url, or pass its website as domain.`
          );
        }
        const best = matches[0];
        dataUrl = await fetchImage(best.url, true);
        slug = `${best.source}-${best.slug}`;
        label = best.name;
        source = best.source;
        sourceUrl = best.url;
        others = matches.slice(1).map((m) => m.name);
      }
      const result: any = await relay.call('import_icon', {
        id: `imported-${slug}-${mode}`,
        name: mode === 'flat' ? `${label} (flat)` : label,
        dataUrl,
        isometric: mode === 'iso'
      });
      return text({ ...result, view: mode, source, sourceUrl, otherMatches: others });
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  'import_folder',
  {
    description:
      'Imports every image file (.svg, .png, .webp, .jpg, .gif, 600 KB max each) found directly in a local folder on the machine running this server, as icons named after their file names. Use it when the user points to a folder of icons. view "iso" treats them as isometric 3D icons, "flat" (default) keeps them flat. Returns the icon ids to use in add_items, and the files that were skipped.',
    inputSchema: {
      path: z.string().min(1),
      view: z.enum(['iso', 'flat']).optional()
    }
  },
  async ({ path, view }) => {
    try {
      const mode = view === 'iso' ? 'iso' : 'flat';
      const files = await listLocalImages(path);
      if (!files.length) throw new Error('No image files found in this folder.');
      const imported: unknown[] = [];
      const skipped: string[] = [];
      for (const file of files) {
        const label = basename(file, extname(file));
        try {
          const result: any = await relay.call('import_icon', {
            id: `imported-file-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${mode}`,
            name: mode === 'flat' ? `${label} (flat)` : label,
            dataUrl: await readLocalImage(file),
            isometric: mode === 'iso'
          });
          imported.push(result);
        } catch (e) {
          skipped.push(`${basename(file)}: ${(e as Error).message}`);
        }
      }
      return text({ view: mode, imported, skipped });
    } catch (e) {
      return fail(e);
    }
  }
);

server.registerTool(
  'add_rectangles',
  {
    description: 'Draws colored zones between two tiles (corners included).',
    inputSchema: {
      rectangles: z
        .array(
          z.object({
            x1: z.number().int(),
            y1: z.number().int(),
            x2: z.number().int(),
            y2: z.number().int(),
            color: z.string().optional()
          })
        )
        .min(1)
    }
  },
  forward('add_rectangles')
);

server.registerTool(
  'add_text',
  {
    description: 'Places free text labels on tiles.',
    inputSchema: {
      texts: z
        .array(z.object({ text: z.string().max(100), fontSize: z.number().optional(), ...xy }))
        .min(1)
    }
  },
  forward('add_text')
);

server.registerTool(
  'move_items',
  {
    description: 'Moves items (id or exact name) to new tiles.',
    inputSchema: { moves: z.array(z.object({ id: z.string(), ...xy })).min(1) }
  },
  forward('move_items')
);

server.registerTool(
  'update_items',
  {
    description: 'Renames items or changes their description or icon.',
    inputSchema: {
      updates: z
        .array(
          z.object({
            id: z.string(),
            name: z.string().max(100).optional(),
            description: z.string().max(1000).optional(),
            icon: z.string().optional()
          })
        )
        .min(1)
    }
  },
  forward('update_items')
);

server.registerTool(
  'delete_elements',
  {
    description:
      'Deletes items, connectors, rectangles or texts by id. Deleting an item also deletes its connectors.',
    inputSchema: { ids: z.array(z.string()).min(1) }
  },
  forward('delete_elements')
);

server.registerTool(
  'auto_layout',
  {
    description:
      'Rearranges items in layers following the connectors. Rectangles and texts are not moved, so place them after laying out.',
    inputSchema: {
      direction: z.enum(['vertical', 'horizontal']).optional(),
      spacing: z.number().int().min(2).max(10).optional()
    }
  },
  forward('auto_layout')
);

server.registerTool(
  'clear_diagram',
  { description: 'Removes everything from the canvas (undoable).', inputSchema: {} },
  forward('clear_diagram')
);

server.registerTool(
  'undo',
  { description: 'Undoes the last change made through this bridge.', inputSchema: {} },
  forward('undo')
);

server.registerTool(
  'redo',
  { description: 'Redoes the last undone change.', inputSchema: {} },
  forward('redo')
);

server.registerTool(
  'export_diagram',
  {
    description: 'Returns the whole diagram as FossFLOW JSON (importable in the app).',
    inputSchema: {}
  },
  forward('export_diagram')
);

await server.connect(new StdioServerTransport());
