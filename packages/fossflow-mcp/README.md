# fossflow-mcp

An MCP server that lets an AI client (Claude, or any MCP client) draw in a FossFLOW tab you have open, live, with undo and redo.

## How it works

```
MCP client  --stdio-->  fossflow-mcp  --WebSocket (127.0.0.1, token)-->  FossFLOW tab
```

The tools run in the browser, on the diagram you are looking at, so manual edits and AI edits share the same canvas. The relay only listens on the loopback interface and refuses connections without the token. The bridge in the app is off unless the page is opened with a relay URL.

## Use

```bash
npm install
npm run build --workspace=packages/fossflow-mcp
```

Declare the server in your MCP client:

```json
{ "mcpServers": { "fossflow": { "command": "node", "args": ["packages/fossflow-mcp/dist/index.js"] } } }
```

Ask the client to call `connection_info`, then open the URL it returns (it contains the one-time port and token and is removed from the address bar once read). Environment variables: `FOSSFLOW_MCP_PORT` (default 3333), `FOSSFLOW_MCP_TOKEN` (default: random per start), `FOSSFLOW_APP_URL` (default `http://localhost:3000`).

## Tools

`connection_info`, `get_state`, `search_icons`, `add_items`, `connect_items`, `import_logo`, `import_folder`, `add_rectangles`, `add_text`, `move_items`, `update_items`, `delete_elements`, `auto_layout`, `clear_diagram`, `undo`, `redo`, `export_diagram`. Batch tools take lists, so a whole diagram is a handful of calls. Items can be referenced by id or by exact name.

Icons come from the packs enabled in the app (core Isoflow by default).

### Logos

`import_logo` adds a brand or product logo the way the editor's Import Icons button does, then returns the icon id to use in `add_items`. Ask the agent, for example, "add the Synology logo, flat" or "import this logo in iso view". `view` is `flat` (default: the logo lies flat on its tile, as for logos and UI elements) or `iso` (treated as an isometric 3D icon).

The logo can also come from an image file on the machine running the server (`path`), and `import_folder` imports every image of a folder at once, named after the file names, for example "import the icons of this folder in iso view". Only image files up to 600 KB are read, and the icons live in the browser session, so they are imported again after a reload.

The logo is looked up by name in two public catalogs, [Homarr dashboard-icons](https://github.com/homarr-labs/dashboard-icons) (Apache-2.0) and [selfh.st/icons](https://selfh.st/icons) (CC BY 4.0, credit selfh.st), or downloaded from an https `url` you give (SVG, PNG, WebP or JPEG, 600 KB max, public hosts only). Nothing is stored in the repository, and logos remain the property of their owners. The catalogs only hold open source and self-hosted apps. For a cloud or SaaS product, the agent is told to search the web for the official logo and pass its image address as `url`; as a last resort, `domain` (for example `appsheet.com`) imports the site's icon at low resolution. `FOSSFLOW_HOMARR_CDN` and `FOSSFLOW_SELFHST_CDN` point to other mirrors.

## Tests

`npm test --workspace=packages/fossflow-mcp` and `npx tsx --test packages/fossflow-app/src/mcpBridge/ops.test.ts`.
