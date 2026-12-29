/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "a01fb1f769dbce230e2034aaef699b44"
  }, {
    "url": "pwa-512x512.png",
    "revision": "23b66f058ff437444ccd112903bc6bad"
  }, {
    "url": "pwa-192x192.png",
    "revision": "bff179f97e485372d0446cd255ebe031"
  }, {
    "url": "index.html",
    "revision": "9e85026fa97fa724d312c7f63bed4633"
  }, {
    "url": "icon.svg",
    "revision": "50f4133a53db56ad2f8c31f9ae02dd66"
  }, {
    "url": "icon-maskable.svg",
    "revision": "01e64e042e881e72fe4d7e2de4ec7d61"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "a12e4bf927de38ab8e0cdb9610c40cf1"
  }, {
    "url": "404.html",
    "revision": "9e85026fa97fa724d312c7f63bed4633"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/index-FRQfPp6-.js",
    "revision": null
  }, {
    "url": "assets/index-DKmQuVC0.css",
    "revision": null
  }, {
    "url": "assets/aistudio/screenshot_1_4c62e882.png",
    "revision": null
  }, {
    "url": "assets/aistudio/screenshot_1_0f6454d3.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "a12e4bf927de38ab8e0cdb9610c40cf1"
  }, {
    "url": "icon-maskable.svg",
    "revision": "01e64e042e881e72fe4d7e2de4ec7d61"
  }, {
    "url": "icon.svg",
    "revision": "50f4133a53db56ad2f8c31f9ae02dd66"
  }, {
    "url": "pwa-192x192.png",
    "revision": "bff179f97e485372d0446cd255ebe031"
  }, {
    "url": "pwa-512x512.png",
    "revision": "23b66f058ff437444ccd112903bc6bad"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "a01fb1f769dbce230e2034aaef699b44"
  }, {
    "url": "manifest.webmanifest",
    "revision": "7894efdb8979a912b533ceb3b4900bc5"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-stylesheets",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-webfonts",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 20,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
