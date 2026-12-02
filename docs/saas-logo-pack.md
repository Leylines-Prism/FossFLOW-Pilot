# SaaS and self-hosted logo pack

Enable it in Settings > Icon Pack Management. Logos are set on an isometric slab and come from two catalogs:

- [Homarr dashboard-icons](https://github.com/homarr-labs/dashboard-icons), Apache-2.0.
- [selfh.st/icons](https://selfh.st/icons), CC BY 4.0 (credit: selfh.st). Only the logos that Homarr does not already have are added, and they can also be found through their tags.

Logos remain the property of their owners and are not stored in this repository.

## How it loads

Nothing is listed up front. The editor reads the two catalogs (names only), shows a short starter list, and adds the logos that match what you type in the icon search box. A service worker downloads each logo from the CDN the first time it is displayed, draws its slab and keeps it in the browser cache. An AI client driving the editor through the MCP server triggers the same search when it asks for an icon by name.

To use another mirror, set `localStorage["fossflow-icon-cdn"]` (Homarr layout) or `localStorage["fossflow-selfhst-cdn"]` (selfh.st layout) to a base URL with the same structure. `npm run build:saas-pack` can still generate the Homarr slabs as local files for offline use; the selfh.st catalog is not part of that mode.
