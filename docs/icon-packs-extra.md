# Extra icon packs (SaaS logos and network devices)

Both packs are listed in Settings > Icon Pack Management, next to AWS, Google Cloud, Azure and Kubernetes, and are enabled the same way.

## SaaS and self-hosted logos

About 2,900 logos from the [Homarr dashboard-icons](https://github.com/homarr-labs/dashboard-icons) catalog (Apache-2.0), each set on an isometric slab. Logos remain the property of their owners and are not stored in this repository.

- **On demand (default).** The catalog list is read from a CDN (jsDelivr, no account needed) and a service worker draws each slab the first time a logo is displayed, then keeps it in the browser cache. Only the logos you use are downloaded. To use another mirror, set `localStorage["fossflow-icon-cdn"]` to a base URL that has the same layout (`<base>/tree.json`, `<base>/svg/<name>.svg`).
- **Fully local.** `npm run build:saas-pack` downloads and generates every slab into `packages/fossflow-app/public/icon-packs/saas/` (about 33 MB, git-ignored). When these files exist they are used instead, with no network needed at run time.

## Network (LAN) elements

Fifteen original isometric devices: switch, router, firewall, access point, rack, rack server, NAS, patch panel, modem, load balancer, workstation, printer, IP camera, IP phone and a WAN cloud. They live in `packages/fossflow-app/public/icon-packs/network/` and are drawn by `npm run build:network-pack`.
