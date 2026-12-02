import { useState, useEffect, useCallback, useMemo } from 'react';
import { flattenCollections } from '@isoflow/isopacks/dist/utils';

// Available icon packs (excluding core isoflow which is always loaded)
export const PACK_NAMES = ['aws', 'gcp', 'azure', 'kubernetes', 'saas', 'network'] as const;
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
  saas: 'SaaS and self-hosted logos',
  network: 'Network (LAN) elements'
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
const ICON_CDN_KEY = 'fossflow-icon-cdn';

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

// Network (LAN) devices: original isometric artwork shipped with the app,
// drawn by scripts/build-network-pack.mjs.
const loadNetworkPack = async (): Promise<any> => {
  const base = `${process.env.PUBLIC_URL || ''}/icon-packs/network/`.replace(/\/\//g, '/');
  const res = await fetch(`${base}index.json`);
  if (!res.ok) throw new Error('The network pack is missing.');
  const data = await res.json();
  return {
    id: 'network',
    name: data.name,
    icons: data.icons.map((i: any) => ({
      id: i.id,
      name: i.name,
      url: `${base}${i.file}`,
      collection: 'network',
      isIsometric: true
    }))
  };
};

const loadSaasPack = async (): Promise<any> => {
  const base = `${process.env.PUBLIC_URL || ''}/icon-packs/saas/`.replace(/\/\//g, '/');
  const mk = (id: string, name: string, file: string) => ({
    id,
    name,
    url: `${base}${file}`,
    collection: 'saas',
    isIsometric: true
  });

  const staticRes = await fetch(`${base}index.json`).catch(() => null);
  if (staticRes?.ok && (staticRes.headers.get('content-type') || '').includes('json')) {
    const data = await staticRes.json();
    return {
      id: 'saas',
      name: data.name,
      icons: data.icons.map((i: any) => mk(i.id, i.name, i.file))
    };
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
  await navigator.serviceWorker.ready;
  if (!(await waitForController(4000))) {
    throw new Error('The logo worker did not start. Reload the page and try again.');
  }
  await new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    navigator.serviceWorker.controller!.postMessage({ type: 'saas-cdn', cdn }, [channel.port2]);
    setTimeout(resolve, 3000);
  });
  const tree = await fetch(`${cdn}/tree.json`).then((r) => {
    if (!r.ok) throw new Error(`Could not read the logo catalog (${r.status}).`);
    return r.json();
  });
  const slugs: string[] = tree.svg.map((f: string) => f.replace(/\.svg$/, ''));
  const known = new Set(slugs);
  const icons = slugs
    .filter((s) => !(/-(light|dark)$/.test(s) && known.has(s.replace(/-(light|dark)$/, ''))))
    .sort()
    .map((s) => mk(`saas-${s}`, prettyName(s), `${s}.svg`));
  return { id: 'saas', name: 'SaaS and self-hosted logos', icons };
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
    case 'network':
      return loadNetworkPack();
    default:
      throw new Error(`Unknown icon pack: ${packName}`);
  }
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
        (packName === 'saas' || packName === 'network') ? pack.icons : flattenCollections([pack]);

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
          iconCount: flattenedIcons.length,
          error: null
        }
      }));

      // Add icons to the loaded icons array
      setLoadedIcons(prev => [...prev, ...flattenedIcons]);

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
            (pack === 'saas' || pack === 'network')
              ? loadedPackData[pack].icons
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
    loadPacksForDiagram,
    isPackEnabled
  ]);
};
