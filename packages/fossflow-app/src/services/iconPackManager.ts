import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { flattenCollections } from '@isoflow/isopacks/dist/utils';

// Available icon packs (excluding core isoflow which is always loaded)
export const PACK_NAMES = ['aws', 'gcp', 'azure', 'kubernetes', 'saas'] as const;
export type IconPackName = (typeof PACK_NAMES)[number];

export interface IconPackInfo {
  name: IconPackName;
  displayName: string;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  iconCount: number;
}

export interface IconPackManagerState {
  lazyLoadingEnabled: boolean;
  enabledPacks: IconPackName[];
  packInfo: Record<IconPackName, IconPackInfo>;
  loadedIcons: any[];
}

// localStorage keys
const LAZY_LOADING_KEY = 'fossflow-lazy-loading-enabled';
const ENABLED_PACKS_KEY = 'fossflow-enabled-icon-packs';

// Pack metadata
const PACK_METADATA: Record<IconPackName, string> = {
  aws: 'AWS Icons',
  gcp: 'Google Cloud Icons',
  azure: 'Azure Icons',
  kubernetes: 'Kubernetes Icons',
  saas: 'SaaS and self-hosted logos (Homarr, selfh.st)'
};

// Load preferences from localStorage
export const loadLazyLoadingPreference = (): boolean => {
  const stored = localStorage.getItem(LAZY_LOADING_KEY);
  return stored === null ? true : stored === 'true'; // Default to true
};

export const saveLazyLoadingPreference = (enabled: boolean): void => {
  localStorage.setItem(LAZY_LOADING_KEY, String(enabled));
};

export const loadEnabledPacks = (): IconPackName[] => {
  const stored = localStorage.getItem(ENABLED_PACKS_KEY);
  if (!stored) return [];
  try {
    return JSON.parse(stored) as IconPackName[];
  } catch {
    return [];
  }
};

export const saveEnabledPacks = (packs: IconPackName[]): void => {
  localStorage.setItem(ENABLED_PACKS_KEY, JSON.stringify(packs));
};

// SaaS and self-hosted logos. Two ways to provide them, tried in this order:
//  1. static files built by scripts/build-saas-pack.mjs (fully local, offline);
//  2. on demand: the catalog comes from the CDN and a small service worker sets
//     each logo on its isometric slab the first time it is displayed, so only
//     the logos in use are downloaded.
const DEFAULT_ICON_CDN = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';
// Slabs are drawn inside a 400x300 canvas; this makes them about as large as
// the built-in Isoflow icons.
const SLAB_SCALE = 0.85;
// selfh.st icons (CC BY 4.0, https://selfh.st/icons) complete the Homarr catalog.
const DEFAULT_SELFHST_CDN = 'https://cdn.jsdelivr.net/gh/selfhst/icons';
const SELFHST_CDN_KEY = 'fossflow-selfhst-cdn';
const ICON_CDN_KEY = 'fossflow-icon-cdn';

const selfhstCdn = (): string => {
  try {
    return (localStorage.getItem(SELFHST_CDN_KEY) || DEFAULT_SELFHST_CDN).replace(/\/$/, '');
  } catch {
    return DEFAULT_SELFHST_CDN;
  }
};

const iconCdn = (): string => {
  try {
    return (localStorage.getItem(ICON_CDN_KEY) || DEFAULT_ICON_CDN).replace(/\/$/, '');
  } catch {
    return DEFAULT_ICON_CDN;
  }
};

const prettyName = (slug: string): string =>
  slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const waitForController = (timeoutMs: number) =>
  new Promise<boolean>((resolve) => {
    if (navigator.serviceWorker.controller) return resolve(true);
    const timer = setTimeout(() => resolve(false), timeoutMs);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

// The catalog holds thousands of logos, so none of them is added to the editor
// up front. The picker shows a short starter list plus the logos already used
// in the saved diagram, and the rest is added by search (see searchSaas).
const STARTER_SLUGS = [
  'docker', 'nextcloud', 'grafana', 'postgresql', 'traefik', 'portainer', 'gitea',
  'jellyfin', 'vaultwarden', 'home-assistant', 'proxmox', 'synology', 'unifi',
  'pfsense', 'wireguard', 'tailscale', 'cloudflare', 'github', 'nginx', 'redis'
];

const usedSaasIds = (): string[] => {
  try {
    const data = JSON.parse(localStorage.getItem('fossflow-last-opened-data') || '{}');
    return (data.items || [])
      .map((i: any) => (typeof i.icon === 'string' ? i.icon : i.icon?.id))
      .filter((id: any) => typeof id === 'string' && id.startsWith('saas-'));
  } catch {
    return [];
  }
};

const withStarters = (pack: { id: string; name: string; catalog: any[] }) => {
  const wanted = new Set([...STARTER_SLUGS.map((s) => `saas-${s}`), ...usedSaasIds()]);
  return { ...pack, icons: pack.catalog.map((c) => c.icon).filter((i) => wanted.has(i.id)) };
};

// Catalog entries are { search, icon }: `search` is the text the query is
// matched against (name plus tags).
const searchTokens = (q: string): string[] =>
  q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);

export const searchCatalog = (catalog: any[], query: string, limit = 40): any[] => {
  const tokens = searchTokens(query);
  if (!tokens.length) return [];
  const scored: Array<[number, any]> = [];
  for (const { search, icon } of catalog) {
    const hay = searchTokens(search).join(' ');
    let score = 0;
    for (const t of tokens) {
      if (hay === t) score += 20;
      else if (hay.startsWith(t)) score += 10;
      else if (hay.includes(t)) score += 5;
      else {
        score = -1;
        break;
      }
    }
    if (score > 0) scored.push([score, icon]);
  }
  return scored
    .sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name))
    .slice(0, limit)
    .map(([, i]) => i);
};

const loadSaasPack = async (): Promise<any> => {
  const base = `${process.env.PUBLIC_URL || ''}/icon-packs/saas/`.replace(/\/\//g, '/');
  const mk = (id: string, name: string, file: string) => ({
    id,
    name,
    url: `${base}${file}`,
    collection: 'saas',
    isIsometric: true,
    scale: SLAB_SCALE
  });

  const staticRes = await fetch(`${base}index.json`).catch(() => null);
  if (staticRes?.ok && (staticRes.headers.get('content-type') || '').includes('json')) {
    const data = await staticRes.json();
    return withStarters({
      id: 'saas',
      name: data.name,
      catalog: data.icons.map((i: any) => ({ search: i.name, icon: mk(i.id, i.name, i.file) }))
    });
  }

  if (!('serviceWorker' in navigator)) {
    throw new Error(
      'This browser cannot load logos on demand. Run "npm run build:saas-pack" instead.'
    );
  }
  const cdn = iconCdn();
  const appBase = base.replace('icon-packs/saas/', '');
  // In production the app's own worker (which imports the logo handler)
  // controls the page. In development it is unregistered, so the handler runs
  // in a worker of its own.
  if (!(await navigator.serviceWorker.getRegistration(appBase))) {
    await navigator.serviceWorker.register(
      `${appBase}slab-sw-standalone.js`,
      { scope: appBase }
    );
  }
  const ready = await Promise.race([
    navigator.serviceWorker.ready.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8000))
  ]);
  if (!ready) {
    throw new Error('The logo worker did not become ready. Reload the page and try again.');
  }
  if (!(await waitForController(4000))) {
    throw new Error('The logo worker did not start. Reload the page and try again.');
  }
  await new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    navigator.serviceWorker.controller!.postMessage(
      { type: 'saas-cdn', cdn, selfhst: selfhstCdn() },
      [channel.port2]
    );
    setTimeout(resolve, 3000);
  });
  const [tree, selfhst] = await Promise.all([
    fetch(`${cdn}/tree.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not read the logo catalog (${r.status}).`);
      return r.json();
    }),
    // The second catalog is optional: without it the first one still works.
    fetch(`${selfhstCdn()}/index.json`)
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
  ]);
  const slugs: string[] = tree.svg.map((f: string) => f.replace(/\.svg$/, ''));
  const known = new Set(slugs);
  const catalog: Array<{ search: string; icon: any }> = slugs
    .filter((s) => !(/-(light|dark)$/.test(s) && known.has(s.replace(/-(light|dark)$/, ''))))
    .sort()
    .map((s) => {
      const icon = mk(`saas-${s}`, prettyName(s), `${s}.svg`);
      return { search: icon.name, icon };
    });
  // selfh.st logos that Homarr does not already have, searchable by tag too.
  for (const e of selfhst as any[]) {
    if (e.SVG !== 'Yes' || known.has(e.Reference)) continue;
    const icon = mk(`saas-selfhst-${e.Reference}`, e.Name, `selfhst/${e.Reference}.svg`);
    catalog.push({ search: `${e.Name} ${e.Tags || ''}`, icon });
  }
  return withStarters({
    id: 'saas',
    name: 'SaaS and self-hosted logos',
    catalog
  });
};

// Dynamic pack loader
export const loadIconPack = async (packName: IconPackName): Promise<any> => {
  switch (packName) {
    case 'aws':
      return (await import('@isoflow/isopacks/dist/aws')).default;
    case 'gcp':
      return (await import('@isoflow/isopacks/dist/gcp')).default;
    case 'azure':
      return (await import('@isoflow/isopacks/dist/azure')).default;
    case 'kubernetes':
      return (await import('@isoflow/isopacks/dist/kubernetes')).default;
    case 'saas':
      return loadSaasPack();
    default:
      throw new Error(`Unknown icon pack: ${packName}`);
  }
};

// Adds icons to a list without ever repeating an id.
const mergeIcons = (list: any[], added: any[]): any[] => {
  const seen = new Set(list.map((i) => i.id));
  const fresh = added.filter((i) => !seen.has(i.id) && seen.add(i.id));
  return fresh.length ? [...list, ...fresh] : list;
};

// React hook for managing icon packs
export const useIconPackManager = (coreIcons: any[]) => {
  const [lazyLoadingEnabled, setLazyLoadingEnabled] = useState<boolean>(() =>
    loadLazyLoadingPreference()
  );

  const [enabledPacks, setEnabledPacks] = useState<IconPackName[]>(() =>
    loadEnabledPacks()
  );

  const [packInfo, setPackInfo] = useState<Record<IconPackName, IconPackInfo>>(() => {
    const info: Record<string, IconPackInfo> = {};
    const packNames: IconPackName[] = [...PACK_NAMES];
    packNames.forEach(name => {
      info[name] = {
        name,
        displayName: PACK_METADATA[name],
        loaded: false,
        loading: false,
        error: null,
        iconCount: 0
      };
    });
    return info as Record<IconPackName, IconPackInfo>;
  });

  const [loadedIcons, setLoadedIcons] = useState<any[]>(coreIcons);
  // Logos of the SaaS catalog that were added to the editor (starters, search
  // results), and the whole catalog they are searched in.
  const enabledPacksRef = useRef<IconPackName[]>(enabledPacks);
  enabledPacksRef.current = enabledPacks;
  const saasShown = useRef(new Map<string, any>());
  const saasCatalog = useRef<any[]>([]);

  const [loadedPackData, setLoadedPackData] = useState<Record<IconPackName, any>>({} as Record<IconPackName, any>);

  // Load a specific pack
  const loadPack = useCallback(async (packName: IconPackName) => {
    // Already loaded?
    if (packInfo[packName].loaded || packInfo[packName].loading) {
      return;
    }

    // Set loading state
    setPackInfo(prev => ({
      ...prev,
      [packName]: { ...prev[packName], loading: true, error: null }
    }));

    try {
      const pack = await loadIconPack(packName);
      const flattenedIcons =
        packName === 'saas' ? pack.icons : flattenCollections([pack]);
      if (packName === 'saas') {
        saasCatalog.current = pack.catalog;
        pack.icons.forEach((i: any) => saasShown.current.set(i.id, i));
      }

      // Store the loaded pack data
      setLoadedPackData(prev => ({
        ...prev,
        [packName]: pack
      }));

      // Update pack info
      setPackInfo(prev => ({
        ...prev,
        [packName]: {
          ...prev[packName],
          loaded: true,
          loading: false,
          iconCount: packName === 'saas' ? pack.catalog.length : flattenedIcons.length,
          error: null
        }
      }));

      // Add icons to the loaded icons array
      setLoadedIcons(prev => mergeIcons(prev, flattenedIcons));

      return flattenedIcons;
    } catch (error) {
      console.error(`Failed to load ${packName} icon pack:`, error);
      setPackInfo(prev => ({
        ...prev,
        [packName]: {
          ...prev[packName],
          loading: false,
          error: error instanceof Error ? error.message : 'Failed to load pack'
        }
      }));
      throw error;
    }
  }, [packInfo]);

  // Enable/disable a pack
  const togglePack = useCallback(async (packName: IconPackName, enabled: boolean) => {
    if (enabled) {
      // Add to enabled packs
      const newEnabledPacks = [...enabledPacks, packName];
      setEnabledPacks(newEnabledPacks);
      saveEnabledPacks(newEnabledPacks);

      // Load the pack
      await loadPack(packName);
    } else {
      // Remove from enabled packs
      const newEnabledPacks = enabledPacks.filter(p => p !== packName);
      setEnabledPacks(newEnabledPacks);
      saveEnabledPacks(newEnabledPacks);

      // Remove icons from loaded icons
      // We need to rebuild the icons array from core + enabled packs
      const newIcons = [coreIcons];
      for (const pack of newEnabledPacks) {
        if (loadedPackData[pack]) {
          newIcons.push(
            pack === 'saas'
              ? Array.from(saasShown.current.values())
              : flattenCollections([loadedPackData[pack]])
          );
        }
      }
      setLoadedIcons(newIcons.flat());
    }
  }, [enabledPacks, loadPack, coreIcons, loadedPackData]);

  // Toggle lazy loading
  const toggleLazyLoading = useCallback((enabled: boolean) => {
    setLazyLoadingEnabled(enabled);
    saveLazyLoadingPreference(enabled);
  }, []);

  // Load all packs (for when lazy loading is disabled)
  const loadAllPacks = useCallback(async () => {
    const allPacks: IconPackName[] = [...PACK_NAMES];
    for (const pack of allPacks) {
      if (!packInfo[pack].loaded && !packInfo[pack].loading) {
        await loadPack(pack);
      }
    }
  }, [packInfo, loadPack]);

  // Auto-detect required packs from diagram data
  const loadPacksForDiagram = useCallback(async (diagramItems: any[]) => {
    if (!diagramItems || diagramItems.length === 0) return;

    // Extract unique collections from diagram items
    const collections = new Set<string>();
    diagramItems.forEach(item => {
      if (item.icon?.collection) {
        collections.add(item.icon.collection);
      }
    });

    // Load any missing packs
    const packsToLoad: IconPackName[] = [];
    collections.forEach(collection => {
      if (collection !== 'isoflow' && collection !== 'imported') {
        const packName = collection as IconPackName;
        if ((PACK_NAMES as readonly string[]).includes(packName)) {
          if (!packInfo[packName].loaded && !packInfo[packName].loading) {
            packsToLoad.push(packName);
          }
        }
      }
    });

    // Load required packs
    for (const pack of packsToLoad) {
      await loadPack(pack);
      // Also add to enabled packs
      if (!enabledPacks.includes(pack)) {
        const newEnabledPacks = [...enabledPacks, pack];
        setEnabledPacks(newEnabledPacks);
        saveEnabledPacks(newEnabledPacks);
      }
    }
  }, [packInfo, enabledPacks, loadPack]);

  // Adds the catalog logos that match a search to the editor, so that only
  // what is looked for is ever listed or downloaded.
  const ensureSaasIcons = useCallback(async (query: string): Promise<any[]> => {
    if (!enabledPacksRef.current.includes('saas')) return [];
    const hits = searchCatalog(saasCatalog.current, query);
    const fresh = hits.filter((i) => !saasShown.current.has(i.id));
    if (fresh.length) {
      fresh.forEach((i) => saasShown.current.set(i.id, i));
      setLoadedIcons((prev) => mergeIcons(prev, fresh));
    }
    return hits;
  }, []);

  const searchTimer = useRef<ReturnType<typeof setTimeout>>();
  const onSearch = useCallback(
    (query: string) => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      if (query.trim().length < 2) return;
      searchTimer.current = setTimeout(() => {
        ensureSaasIcons(query);
      }, 250);
    },
    [ensureSaasIcons]
  );

  const isPackEnabled = useCallback((packName: IconPackName) => enabledPacks.includes(packName), [enabledPacks]);

  // Initialize: Load enabled packs or all packs depending on lazy loading setting
  useEffect(() => {
    const initialize = async () => {
      if (!lazyLoadingEnabled) {
        // Load all packs immediately
        await loadAllPacks();
      } else {
        // Load only enabled packs
        for (const pack of enabledPacks) {
          if (!packInfo[pack].loaded && !packInfo[pack].loading) {
            await loadPack(pack);
          }
        }
      }
    };
    initialize();
  }, []); // Only run once on mount

  return useMemo(() => {
    return {
      lazyLoadingEnabled,
      enabledPacks,
      packInfo,
      loadedIcons,
      togglePack,
      toggleLazyLoading,
      loadAllPacks,
      ensureSaasIcons,
      onSearch,
      loadPacksForDiagram,
      isPackEnabled
    };
  }, [
    lazyLoadingEnabled,
    enabledPacks,
    packInfo,
    loadedIcons,
    togglePack,
    toggleLazyLoading,
    loadAllPacks,
    ensureSaasIcons,
    onSearch,
    loadPacksForDiagram,
    isPackEnabled
  ]);
};
