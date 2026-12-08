(function () {
  "use strict";

  const banner = document.createElement('div');
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  banner.style.cssText = 'display:none;position:sticky;top:0;z-index:10000;padding:7px 10px;background:#f4d35e;color:#222;font-size:14px;font-weight:bold;text-align:center;border-bottom:1px solid #d7b84d;';
  document.body.insertBefore(banner, document.body.firstChild);

  function showBanner(message) {
    banner.textContent = message;
    banner.style.display = 'block';
  }

  function hideBanner() {
    banner.style.display = 'none';
  }

  window.addEventListener('offline', function () {
    showBanner('Offline mode active');
  });

  window.addEventListener('online', hideBanner);

  if (!navigator.onLine) {
    showBanner('Offline mode active');
  }

  if (!('serviceWorker' in navigator)) {
    return;
  }

  const registration = navigator.serviceWorker.register('./sw.js', {
    updateViaCache: 'none'
  }).catch(function (error) {
    console.warn('Service worker registration failed:', error);
    return null;
  });

  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (hadController) {
      window.location.reload();
    }
  }, { once: true });

  navigator.serviceWorker.addEventListener('message', function (event) {
    if (!event.data || event.data.type !== 'BHAJAN_CACHE_COMPLETE') {
      return;
    }

    if (event.data.failed > 0) {
      console.warn('Some bhajans could not be cached for offline use:', event.data.failed);
      showBanner('Offline preparation incomplete. Please reload while online.');
      return;
    }

    showBanner(event.data.updated > 0
      ? 'Updated ' + event.data.updated + ' bhajan(s) for offline use'
      : 'Bhajans are ready for offline use');
    window.setTimeout(function () {
      if (navigator.onLine) {
        hideBanner();
      }
    }, 3500);
  });

  window.addEventListener('load', function () {
    if (!navigator.onLine || !window.p1 || !window.p2 || !window.p3) {
      return;
    }

    const paths = Array.from(new Set(window.p1.concat(window.p2, window.p3)
      .map(function (bhajan) {
        return 'bhajans/' + bhajan.dir + '/' + bhajan.id + '.txt';
      })));

    showBanner('Preparing bhajans for offline use...');

    const manifestPromise = fetch('./bhajan-manifest.json?check=' + Date.now(), {
      cache: 'no-store'
    }).then(function (response) {
      if (!response.ok) {
        throw new Error('Unable to fetch bhajan manifest');
      }
      return response.json();
    }).then(function (data) {
      if (!data || !data.files || typeof data.files !== 'object') {
        throw new Error('Invalid bhajan manifest');
      }
      return data.files;
    });

    registration
      .then(function (registered) {
        if (!registered) {
          throw new Error('Service worker registration is unavailable');
        }
        return navigator.serviceWorker.ready;
      })
      .then(function (readyRegistration) {
        if (!readyRegistration.active) {
          throw new Error('No active service worker is available');
        }
        return manifestPromise.then(function (hashes) {
          readyRegistration.active.postMessage({
            type: 'CACHE_BHAJANS',
            paths: paths,
            hashes: hashes
          });
        });
      })
      .catch(function (error) {
        console.warn('Unable to prepare bhajans for offline use:', error);
        showBanner('Offline preparation failed. Please reload while online.');
      });
  });
}());
