#!/usr/bin/env node
// Draws the "Network (LAN) elements" icon pack: simple isometric devices made
// of boxes with a few details. The output is original artwork, small enough to
// be committed.
//
//   node scripts/build-network-pack.mjs
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '../packages/fossflow-app/public/icon-packs/network'
);

const C = 0.866;
const f = (n) => Math.round(n * 10) / 10;
// Isometric projection of a point of a box that spans x 0..W, y 0..D, z 0..H.
const proj = (W, D, H) => (x, y, z) => [
  f(200 + (x - y) * C),
  f(150 + (x + y) * 0.5 - z - (W + D) * 0.25 + H / 2)
];
const poly = (pts, fill, extra = '') =>
  `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${fill}" ${extra}/>`;

const PALETTE = {
  body: ['#e9edf2', '#c3cad4', '#a3acb9'], // top, left face, right face
  dark: ['#4b5563', '#374151', '#2b3440'],
  blue: ['#8fb8ff', '#5b8def', '#3f6fd1'],
  green: ['#a7e3b3', '#6cc787', '#4aa766'],
  orange: ['#ffd18a', '#f5a94a', '#d98a26'],
  red: ['#ffa9a0', '#ee7468', '#cf5448']
};

// A box with decorations drawn by `decorate(ctx)` on its two visible faces.
const box = ({ W, D, H, tone = 'body', decorate }) => {
  const P = proj(W, D, H);
  const [top, left, right] = PALETTE[tone];
  let s = poly([P(0, 0, H), P(W, 0, H), P(W, D, H), P(0, D, H)], top, 'stroke="#fff" stroke-opacity=".5"');
  s += poly([P(0, D, H), P(W, D, H), P(W, D, 0), P(0, D, 0)], left);
  s += poly([P(W, 0, H), P(W, D, H), P(W, D, 0), P(W, 0, 0)], right);
  if (decorate) {
    // L(u,v): left face (u along x, v up). R(u,v): right face (u along y).
    s += decorate({
      P,
      W,
      D,
      H,
      L: (u, v) => P(u, D, v),
      R: (u, v) => P(W, u, v),
      quadL: (u1, v1, u2, v2, fill) => poly([P(u1, D, v1), P(u2, D, v1), P(u2, D, v2), P(u1, D, v2)], fill),
      quadR: (u1, v1, u2, v2, fill) => poly([P(W, u1, v1), P(W, u2, v1), P(W, u2, v2), P(W, u1, v2)], fill),
      quadT: (x1, y1, x2, y2, z, fill) => poly([P(x1, y1, z), P(x2, y1, z), P(x2, y2, z), P(x1, y2, z)], fill)
    });
  }
  return s;
};

const ports = (n, v1, v2, fill = '#1f2937') => ({ W, quadL }) => {
  let s = '';
  const w = (W - 16) / n;
  for (let i = 0; i < n; i++) s += quadL(8 + i * w + 1, v1, 8 + (i + 1) * w - 1, v2, fill);
  return s;
};

const leds = ({ quadL }, n, y, color = '#4ade80') => {
  let s = '';
  for (let i = 0; i < n; i++) s += quadL(8 + i * 7, y, 12 + i * 7, y + 3, color);
  return s;
};

const antenna = (P, x, y, z, h) =>
  `<line x1="${P(x, y, z)[0]}" y1="${P(x, y, z)[1]}" x2="${P(x, y, z + h)[0]}" y2="${P(x, y, z + h)[1]}" stroke="#374151" stroke-width="5" stroke-linecap="round"/>`;

const DEVICES = {
  switch: {
    name: 'Switch',
    svg: () =>
      box({ W: 150, D: 90, H: 26, decorate: (c) => ports(8, 6, 16)(c) + leds(c, 8, 19) })
  },
  router: {
    name: 'Router',
    svg: () => {
      const P = proj(130, 90, 24);
      return (
        box({ W: 130, D: 90, H: 24, tone: 'blue', decorate: (c) => ports(4, 6, 15)(c) + leds(c, 5, 18, '#fff') }) +
        antenna(P, 20, 20, 24, 60) +
        antenna(P, 110, 20, 24, 60)
      );
    }
  },
  firewall: {
    name: 'Firewall',
    svg: () =>
      box({
        W: 130,
        D: 90,
        H: 60,
        tone: 'red',
        decorate: ({ quadL, quadR, W, D }) => {
          let s = '';
          for (let r = 0; r < 4; r++)
            for (let i = 0; i < 4; i++) {
              const off = r % 2 ? 0 : 14;
              s += quadL(6 + i * 30 + (off ? 0 : 0), 6 + r * 13, 6 + i * 30 + 26, 6 + r * 13 + 10, '#fff3');
            }
          for (let r = 0; r < 4; r++) s += quadR(8, 6 + r * 13, D - 8, 6 + r * 13 + 10, '#0002');
          return s;
        }
      })
  },
  'access-point': {
    name: 'Wi-Fi access point',
    svg: () => {
      const P = proj(70, 70, 20);
      const [cx, cy] = P(35, 35, 20);
      return (
        box({ W: 70, D: 70, H: 20, decorate: ({ quadL }) => quadL(28, 6, 42, 9, '#4ade80') }) +
        [26, 44, 62]
          .map(
            (r, i) =>
              `<path d="M ${cx - r} ${cy - 14 - i * 2} Q ${cx} ${cy - 14 - r * 0.9 - i * 6} ${cx + r} ${cy - 14 - i * 2}" fill="none" stroke="#3f6fd1" stroke-width="5" stroke-linecap="round" opacity="${1 - i * 0.2}"/>`
          )
          .join('')
      );
    }
  },
  'rack-server': {
    name: 'Rack server',
    svg: () =>
      box({
        W: 150,
        D: 100,
        H: 28,
        tone: 'dark',
        decorate: ({ quadL }) => {
          let s = '';
          for (let i = 0; i < 4; i++) s += quadL(8 + i * 24, 6, 28 + i * 24, 20, '#6b7280');
          return s + quadL(120, 8, 124, 12, '#4ade80') + quadL(128, 8, 132, 12, '#fbbf24');
        }
      })
  },
  rack: {
    name: 'Server rack',
    svg: () =>
      box({
        W: 80,
        D: 90,
        H: 150,
        tone: 'dark',
        decorate: ({ quadL, quadR }) => {
          let s = '';
          for (let i = 0; i < 7; i++) s += quadL(6, 8 + i * 20, 74, 22 + i * 20, '#6b7280') + quadL(60, 13 + i * 20, 64, 17 + i * 20, '#4ade80');
          return s + quadR(10, 10, 80, 140, '#0003');
        }
      })
  },
  nas: {
    name: 'NAS',
    svg: () =>
      box({
        W: 90,
        D: 90,
        H: 70,
        tone: 'dark',
        decorate: ({ quadL }) => {
          let s = '';
          for (let i = 0; i < 4; i++) s += quadL(6 + i * 20, 8, 22 + i * 20, 52, '#9ca3af') + quadL(10 + i * 20, 56, 18 + i * 20, 59, '#4ade80');
          return s;
        }
      })
  },
  'patch-panel': {
    name: 'Patch panel',
    svg: () =>
      box({
        W: 150,
        D: 40,
        H: 16,
        tone: 'dark',
        decorate: ({ quadL }) => {
          let s = '';
          for (let i = 0; i < 12; i++) s += quadL(8 + i * 11.5, 4, 8 + i * 11.5 + 8, 12, '#d1d5db');
          return s;
        }
      })
  },
  modem: {
    name: 'Modem / ONT',
    svg: () =>
      box({ W: 80, D: 60, H: 70, tone: 'orange', decorate: (c) => leds(c, 5, 52, '#fff') + c.quadL(8, 10, 40, 20, '#0003') })
  },
  'load-balancer': {
    name: 'Load balancer',
    svg: () =>
      box({
        W: 130,
        D: 90,
        H: 36,
        tone: 'green',
        decorate: ({ quadL, quadR }) =>
          quadL(8, 10, 40, 14, '#fff') + quadL(8, 18, 70, 22, '#fff') + quadL(8, 26, 100, 30, '#fff') + quadR(10, 8, 80, 28, '#0002')
      })
  },
  workstation: {
    name: 'Workstation',
    svg: () => {
      const P = proj(110, 50, 90);
      return (
        box({ W: 50, D: 70, H: 90, tone: 'dark', decorate: ({ quadL }) => quadL(8, 60, 30, 64, '#9ca3af') + quadL(8, 8, 18, 18, '#4ade80') })
      );
    }
  },
  printer: {
    name: 'Printer',
    svg: () =>
      box({
        W: 110,
        D: 90,
        H: 40,
        decorate: ({ quadL, quadT }) => quadT(20, 15, 90, 75, 40, '#f8fafc') + quadL(8, 6, 60, 14, '#6b7280') + quadL(74, 6, 80, 12, '#4ade80')
      })
  },
  camera: {
    name: 'IP camera',
    svg: () => {
      const P = proj(40, 40, 20);
      const [cx, cy] = P(20, 20, 20);
      return (
        box({ W: 40, D: 40, H: 20, tone: 'dark' }) +
        `<ellipse cx="${cx}" cy="${cy - 32}" rx="30" ry="30" fill="#e9edf2" stroke="#a3acb9" stroke-width="3"/>` +
        `<circle cx="${cx + 8}" cy="${cy - 30}" r="14" fill="#1f2937"/><circle cx="${cx + 11}" cy="${cy - 33}" r="4" fill="#9ca3af"/>`
      );
    }
  },
  'ip-phone': {
    name: 'IP phone',
    svg: () =>
      box({
        W: 70,
        D: 80,
        H: 20,
        tone: 'dark',
        decorate: ({ quadT }) => quadT(8, 8, 36, 40, 20, '#6ee7b7') + quadT(42, 8, 64, 40, 20, '#9ca3af') + quadT(8, 46, 64, 72, 20, '#6b7280')
      })
  },
  'wan-cloud': {
    name: 'WAN / Internet',
    svg: () =>
      `<ellipse cx="200" cy="215" rx="130" ry="46" fill="#a3acb9"/><ellipse cx="200" cy="200" rx="130" ry="46" fill="#e9edf2"/>` +
      `<g fill="#8fb8ff"><circle cx="150" cy="135" r="44"/><circle cx="210" cy="115" r="56"/><circle cx="265" cy="140" r="40"/><rect x="110" y="140" width="200" height="40" rx="20"/></g>`
  }
};

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const icons = [];
for (const [slug, { name, svg }] of Object.entries(DEVICES)) {
  const file = `${slug}.svg`;
  await writeFile(
    join(OUT, file),
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">${svg()}</svg>`
  );
  icons.push({ id: `network-${slug}`, name, file });
}
await writeFile(join(OUT, 'index.json'), JSON.stringify({ id: 'network', name: 'Network (LAN) elements', icons }));
console.log(`Network pack: ${icons.length} icons in ${OUT}`);
