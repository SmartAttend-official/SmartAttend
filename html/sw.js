const CACHE_NAME = 'smartattend-core-v5';
const OFFLINE_DB_NAME = 'smartattend-offline-db';
const OFFLINE_DB_VERSION = 2;
const OFFLINE_STORE_NAME = 'syncQueue';
const OFFLINE_SYNCED_STORE = 'syncedHistory';
const MAX_QUEUE_AGE_MS = 24 * 60 * 60 * 1000;

const ASSETS = [
  '../index.html',
  'student_login.html',
  'Login.html',
  'admin_login.html',
  'dashboard1.html',
  'Lab_Attendance.html',
  'Setting.html',
  '../backend/config.js',
  '../backend/offlineQueue.js',
  '../backend/profAuth.js',
  '../images/bg1.1.png'
];

function openOfflineDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE_NAME)) {
        db.createObjectStore(OFFLINE_STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(OFFLINE_SYNCED_STORE)) {
        db.createObjectStore(OFFLINE_SYNCED_STORE, { keyPath: 'signature' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllQueuedItems() {
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE_NAME, 'readonly');
    const req = tx.objectStore(OFFLINE_STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function markItemSynced(id, signature) {
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([OFFLINE_STORE_NAME, OFFLINE_SYNCED_STORE], 'readwrite');
    tx.objectStore(OFFLINE_STORE_NAME).delete(id);
    if (signature) {
      tx.objectStore(OFFLINE_SYNCED_STORE).put({ signature, syncedAt: Date.now() });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteQueuedItem(id) {
  const db = await openOfflineDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE_NAME, 'readwrite');
    tx.objectStore(OFFLINE_STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function replayOfflineQueue() {
  const items = await getAllQueuedItems();
  if (!items.length) return;
  const now = Date.now();

  for (const item of items) {
    const ts = item.timestamp ? new Date(item.timestamp).getTime() : 0;
    if (!ts || (now - ts) >= MAX_QUEUE_AGE_MS) {
      await deleteQueuedItem(item.id);
      continue;
    }

    const res = await fetch(item.url, {
      method: 'POST',
      headers: item.headers || { 'Content-Type': 'application/json' },
      body: JSON.stringify(item.payload)
    });

    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.status === 'success' || data.duplicate) {
        const sig = item.signature || (item.payload && item.payload._offlineMeta && item.payload._offlineMeta.signature);
        await markItemSynced(item.id, sig);
        try {
          const allClients = await self.clients.matchAll({ type: 'window' });
          for (const client of allClients) {
            client.postMessage({ type: 'OFFLINE_ITEM_SYNCED', signature: sig });
          }
        } catch (_) {}
      }
    }
  }
}

// Install Service Worker
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(ASSETS.map(url => cache.add(url)));
    }).then(() => self.skipWaiting())
  );
});

// Activate & Clear Old Caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// Background Sync: Replay queued offline attendance even if tab is closed
self.addEventListener('sync', (event) => {
  if (event.tag === 'smartattend-sync-queue') {
    event.waitUntil(replayOfflineQueue());
  }
});

// Fetch Strategy: Network First, then Cache fallback for same-origin GET assets
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request).then((networkRes) => {
      if (networkRes && networkRes.ok) {
        const clone = networkRes.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
      }
      return networkRes;
    }).catch(() => {
      return caches.match(event.request);
    })
  );
});
