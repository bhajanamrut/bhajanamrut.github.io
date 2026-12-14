const CACHE_PREFIX = 'bhajanamrut.github.io-offline-';
const CACHE_NAME = CACHE_PREFIX + 'v1';
const APP_SHELL = [
  './',
  './index.html',
  './bhajan.html',
  './bhajan-manifest.json',
  './css/index.css',
  './scripts/indexdata.js',
  './scripts/part1.js',
  './scripts/part2.js',
  './scripts/part3.js',
  './scripts/index.js',
  './scripts/offline.js',
  './images/Search.png',
  './images/datta2.png',
  './images/favicons/site.webmanifest',
  './images/favicons/android-chrome-192x192.png',
  './images/favicons/android-chrome-512x512.png',
  './images/favicons/favicon-32x32.png',
  './images/favicons/favicon-16x16.png',
  './images/favicons/apple-touch-icon.png',
  './images/favicons/favicon.ico'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) {
        const requests = APP_SHELL.map(function (path) {
          return new Request(new URL(path, self.registration.scope), {
            cache: 'reload'
          });
        });
        return cache.addAll(requests);
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys
          .filter(function (key) {
            return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME;
          })
          .map(function (key) {
            return caches.delete(key);
          }));
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener('message', function (event) {
  if (!event.data || event.data.type !== 'CACHE_BHAJANS') {
    return;
  }

  const client = event.source;
  event.waitUntil(cacheBhajans(event.data.paths, event.data.hashes, client).catch(function (error) {
    console.error('Unable to prepare offline bhajans:', error);
    if (client) {
      client.postMessage({
        type: 'BHAJAN_CACHE_COMPLETE',
        cached: 0,
        updated: 0,
        failed: 1
      });
    }
  }));
});

function cacheBhajans(paths, hashes, client) {
  const requestedPaths = Array.isArray(paths) ? paths : [];
  const acceptedPaths = requestedPaths.filter(function (path) {
    return typeof path === 'string' && /^bhajans\/[1-3]\/[\w.-]+\.txt$/.test(path);
  });
  const validPaths = Array.from(new Set(acceptedPaths));
  const requestedPathSet = new Set(validPaths);
  let nextIndex = 0;
  let cached = 0;
  let updated = 0;
  let failed = requestedPaths.length - acceptedPaths.length;

  return caches.open(CACHE_NAME).then(function (cache) {
    const stateUrl = new URL('__bhajan_offline_state__', self.registration.scope);

    return cache.match(stateUrl).then(function (stateResponse) {
      if (!stateResponse) {
        return {};
      }

      return stateResponse.json().catch(function (error) {
        console.error('Unable to read cached bhajan metadata:', error);
        return {};
      });
    }).then(function (savedHashes) {
      if (!savedHashes || typeof savedHashes !== 'object' || Array.isArray(savedHashes)) {
        savedHashes = {};
      }

      const currentHashes = {};
      const workers = Array.from({ length: Math.min(8, validPaths.length) }, function () {
        return (async function () {
          while (nextIndex < validPaths.length) {
            const path = validPaths[nextIndex++];
            let hash = hashes && hashes[path];
            const url = new URL(path, self.registration.scope);

            const hasManifestHash = typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash);
            if (!hasManifestHash) {
              hash = null;
            }

            let existing = null;
            try {
              existing = await cache.match(url);
              if (hasManifestHash && existing && savedHashes[path] === hash) {
                currentHashes[path] = hash;
                cached++;
                continue;
              }

              const response = await fetch(url, { cache: 'no-cache' });
              if (!response.ok) {
                throw new Error('Request failed with status ' + response.status);
              }

              if (!hash) {
                if (!self.crypto || !self.crypto.subtle) {
                  throw new Error('SHA-256 is unavailable for an unlisted bhajan');
                }
                const digest = await self.crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
                hash = Array.from(new Uint8Array(digest)).map(function (byte) {
                  return byte.toString(16).padStart(2, '0');
                }).join('');
              }

              await cache.put(url, response);
              currentHashes[path] = hash;
              cached++;
              updated++;
            } catch (error) {
              failed++;
              if (existing && savedHashes[path]) {
                currentHashes[path] = savedHashes[path];
              }
            }
          }
        }());
      });

      return Promise.all(workers).then(function () {
        const stalePaths = Object.keys(savedHashes).filter(function (path) {
          return !requestedPathSet.has(path) &&
            /^bhajans\/[1-3]\/[\w.-]+\.txt$/.test(path);
        });

        return Promise.all(stalePaths.map(function (path) {
          return cache.delete(new URL(path, self.registration.scope));
        })).then(function () {
          return cache.put(stateUrl, new Response(JSON.stringify(currentHashes), {
            headers: { 'Content-Type': 'application/json' }
          }));
        });
      }).then(function () {
        if (client) {
          client.postMessage({
            type: 'BHAJAN_CACHE_COMPLETE',
            cached: cached,
            updated: updated,
            failed: failed
          });
        }
      });
    });
  });
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then(function (response) {
        if (!response.ok) {
          return response;
        }

        return caches.open(CACHE_NAME)
          .then(function (cache) {
            return cache.put(request, response.clone()).then(function () {
              return response;
            });
          });
      })
      .catch(function () {
        return caches.match(request, { ignoreSearch: true }).then(function (cached) {
          if (cached) {
            return cached;
          }

          if (request.mode === 'navigate') {
            const fallbackPath = url.pathname.endsWith('/bhajan.html')
              ? './bhajan.html'
              : (url.pathname === new URL('./', self.registration.scope).pathname ||
                url.pathname.endsWith('/index.html') ? './index.html' : null);

            if (fallbackPath) {
              return caches.match(new URL(fallbackPath, self.registration.scope));
            }

            return new Response('This page is not available offline.', {
              status: 503,
              statusText: 'Offline'
            });
          }

          return Response.error();
        });
      })
  );
});
