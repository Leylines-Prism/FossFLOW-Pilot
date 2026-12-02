import { flattenCollections } from '@isoflow/isopacks/dist/utils';
import isoflowIsopack from '@isoflow/isopacks/dist/isoflow';

// Core isoflow icons (always loaded). Icons found in public/local-icons are
// appended before the app renders, see loadLocalIcons.
export const coreIcons: any[] = flattenCollections([isoflowIsopack]);

interface LocalIconEntry {
  id: string;
  name: string;
  file: string;
  isIsometric?: boolean;
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

// Local icon sets live in public/local-icons (ignored by git, see
// scripts/build-local-icons.mjs). They are optional: no manifest, no icons.
// Images are turned into data URLs so diagrams stay portable.
export const loadLocalIcons = async (): Promise<void> => {
  try {
    const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
    const res = await fetch(`${base}/local-icons/manifest.json`, { cache: 'no-cache' });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return;
    const entries: LocalIconEntry[] = (await res.json()).icons || [];
    const known = new Set(coreIcons.map((i) => i.id));
    const icons = await Promise.all(
      entries
        .filter((e) => e.id && e.file && !known.has(e.id))
        .map(async (e) => {
          const r = await fetch(`${base}/local-icons/${encodeURIComponent(e.file)}`);
          if (!r.ok) return null;
          return {
            id: e.id,
            name: e.name,
            url: await toDataUrl(await r.blob()),
            collection: 'local',
            isIsometric: e.isIsometric !== false
          };
        })
    );
    icons.forEach((icon) => icon && coreIcons.push(icon));
  } catch (e) {
    console.warn('Local icons not loaded:', e);
  }
};
