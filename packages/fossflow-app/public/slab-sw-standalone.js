/* eslint-disable no-restricted-globals */
// Development only: the app service worker is not registered there, so this
// wrapper runs the logo handler on its own.
importScripts('icon-packs/slab-sw.js');
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
