const CACHE_NAME = 'smartattend-student-v4';
const OFFLINE_DB_NAME = 'smartattend-offline-db';
const OFFLINE_STORE_NAME = 'syncQueue';
const MAX_QUEUE_AGE_MS = 24 * 60 * 60 * 1000;

const ASSETS = [
  './',
  'index.html',
  'student_login.html',
  'student_dashboard.html',
  'student_forget.html',
  'backend/config.js',
  'backend/student_login.js',
  'backend/student_dashboard.js',
  'backend/student_forget.js',
  'images/bg1.1.png',
  'images/logo.png',
  'icon.png',
  'manifest.json'
];

function openOfflineDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE_NAME)) {
        db.createObjectStore(OFFLINE_STORE_NAME, { keyPath: 'id', autoIncrement: true });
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
        await deleteQueuedItem(item.id);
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

// Background Sync: Replay queued offline requests when connectivity returns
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
