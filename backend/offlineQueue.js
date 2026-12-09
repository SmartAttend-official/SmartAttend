/**
 * SmartAttend Shared Offline Queue & Portable Backup Engine
 * Ensures classroom & lab attendance taken offline stays synchronized across
 * IndexedDB, localStorage, and Service Worker Background Sync, and supports
 * cross-laptop recovery via portable signed JSON export/import.
 */
(function (global) {
  const QUEUE_KEY = 'smartattend_offline_queue';
  const OFFLINE_KEY_STORAGE = 'smartattend_offline_key';
  const DB_NAME = 'smartattend-offline-db';
  const DB_VERSION = 2;
  const STORE_QUEUE = 'syncQueue';
  const STORE_SYNCED = 'syncedHistory';
  const MAX_QUEUE_AGE_MS = 24 * 60 * 60 * 1000;

  let _syncPromise = null;

  function getStored(key) {
    try {
      return sessionStorage.getItem(key) || localStorage.getItem(key) || '';
    } catch (_) {
      return '';
    }
  }

  function openDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          db.createObjectStore(STORE_QUEUE, { keyPath: 'id', autoIncrement: true });
        }
        if (!db.objectStoreNames.contains(STORE_SYNCED)) {
          db.createObjectStore(STORE_SYNCED, { keyPath: 'signature' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetAll(storeName) {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
    } catch (_) {
      return [];
    }
  }

  async function idbPut(storeName, value) {
    try {
      const db = await openDB();
      await new Promise((resolve) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
  }

  async function idbDelete(storeName, key) {
    if (key === undefined || key === null) return;
    try {
      const db = await openDB();
      await new Promise((resolve) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
  }

  function readLocalQueue() {
    try {
      const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function writeLocalQueue(queue) {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    } catch (_) {}
  }

  function isFresh(timestamp) {
    if (!timestamp) return false;
    const ms = new Date(timestamp).getTime();
    return !isNaN(ms) && (Date.now() - ms) < MAX_QUEUE_AGE_MS;
  }

  async function signPayload(payload, timestamp) {
    const signingKey =
      getStored(OFFLINE_KEY_STORAGE) ||
      getStored('smartattend_token') ||
      getStored('token') ||
      'smartattend_default_offline_key';

    const cleanPayload = { ...payload };
    delete cleanPayload._offlineMeta;
    const dataToSign = JSON.stringify(cleanPayload) + '|' + timestamp;

    try {
      const enc = new TextEncoder();
      const keyData = await crypto.subtle.importKey(
        'raw',
        enc.encode(signingKey),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const sigBuf = await crypto.subtle.sign('HMAC', keyData, enc.encode(dataToSign));
      return Array.from(new Uint8Array(sigBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch (_) {
      return 'sig_' + Math.random().toString(36).substring(2) + Date.now().toString(36);
    }
  }

  async function ensureOfflineKey() {
    const existing = getStored(OFFLINE_KEY_STORAGE);
    if (existing) return existing;

    const token = getStored('smartattend_token') || getStored('token');
    const scriptUrl = global.SMART_ATTEND_CONFIG && global.SMART_ATTEND_CONFIG.SCRIPT_URL;
    if (!token || !scriptUrl || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return '';
    }

    try {
      const res = await fetch(scriptUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ action: 'get_offline_key' })
      });
      if (!res.ok) return '';
      const data = await res.json();
      if (data && data.status === 'success' && data.offlineKey) {
        try {
          localStorage.setItem(OFFLINE_KEY_STORAGE, data.offlineKey);
          sessionStorage.setItem(OFFLINE_KEY_STORAGE, data.offlineKey);
        } catch (_) {}
        return data.offlineKey;
      }
    } catch (_) {}
    return '';
  }

  async function enqueue(payload) {
    const timestamp = new Date().toISOString();
    const signature = await signPayload(payload, timestamp);
    const signer = getStored('userEmail');

    payload._offlineMeta = {
      timestamp: timestamp,
      signature: signature,
      signer: signer
    };

    const existing = readLocalQueue().filter((item) => isFresh(item.timestamp));
    const deduped = existing.filter((item) => item.signature !== signature);
    const entry = {
      id: signature,
      payload: payload,
      timestamp: timestamp,
      signature: signature
    };
    deduped.push(entry);
    writeLocalQueue(deduped);

    const token = getStored('smartattend_token') || getStored('token');
    const scriptUrl = (global.SMART_ATTEND_CONFIG && global.SMART_ATTEND_CONFIG.SCRIPT_URL) || '';

    await idbPut(STORE_QUEUE, {
      id: signature,
      url: scriptUrl,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      },
      payload: payload,
      timestamp: timestamp,
      signature: signature
    });

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'SyncManager' in global) {
      navigator.serviceWorker.ready
        .then((reg) => reg.sync.register('smartattend-sync-queue'))
        .catch(() => {});
    }

    return entry;
  }

  async function getMergedQueue() {
    const syncedRows = await idbGetAll(STORE_SYNCED);
    const syncedSet = new Set(syncedRows.map((r) => r.signature));

    const localItems = readLocalQueue();
    const idbItems = await idbGetAll(STORE_QUEUE);

    const bySig = new Map();
    for (const item of [...localItems, ...idbItems]) {
      const sig = item.signature || item.payload?._offlineMeta?.signature || String(item.id || '');
      if (!sig || syncedSet.has(sig)) continue;
      if (!isFresh(item.timestamp || item.payload?._offlineMeta?.timestamp)) {
        if (item.id !== undefined) await idbDelete(STORE_QUEUE, item.id);
        continue;
      }
      if (!bySig.has(sig)) {
        bySig.set(sig, {
          id: item.id !== undefined ? item.id : sig,
          signature: sig,
          timestamp: item.timestamp || item.payload?._offlineMeta?.timestamp,
          payload: item.payload,
          headers: item.headers || null
        });
      }
    }

    // Prune expired entries from syncedHistory as well
    const now = Date.now();
    for (const row of syncedRows) {
      if (!row.syncedAt || (now - row.syncedAt) >= MAX_QUEUE_AGE_MS) {
        await idbDelete(STORE_SYNCED, row.signature);
      }
    }

    return Array.from(bySig.values());
  }

  async function syncAll(options = {}) {
    if (_syncPromise) return _syncPromise;

    _syncPromise = (async () => {
      const queue = await getMergedQueue();
      if (!queue.length) {
        writeLocalQueue([]);
        return { synced: 0, remaining: 0 };
      }

      const scriptUrl = global.SMART_ATTEND_CONFIG && global.SMART_ATTEND_CONFIG.SCRIPT_URL;
      if (!scriptUrl) return { synced: 0, remaining: queue.length };

      const activeToken = getStored('smartattend_token') || getStored('token');
      const remainingQueue = [];
      let syncedCount = 0;

      for (const item of queue) {
        try {
          if (item.payload && !item.payload._offlineMeta) {
            item.payload._offlineMeta = {
              timestamp: item.timestamp,
              signature: item.signature,
              signer: getStored('userEmail')
            };
          }

          const storedAuth = item.headers && (item.headers.Authorization || item.headers.authorization);
          const authHeader = activeToken ? `Bearer ${activeToken}` : storedAuth;

          const res = await fetch(scriptUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(authHeader ? { 'Authorization': authHeader } : {})
            },
            body: JSON.stringify(item.payload)
          });

          const data = await res.json().catch(() => ({}));
          if (res.ok && (data.status === 'success' || data.duplicate)) {
            syncedCount++;
            await idbDelete(STORE_QUEUE, item.id);
            if (item.signature && item.id !== item.signature) {
              await idbDelete(STORE_QUEUE, item.signature);
            }
            await idbPut(STORE_SYNCED, { signature: item.signature, syncedAt: Date.now() });
          } else {
            remainingQueue.push({
              id: item.id,
              payload: item.payload,
              timestamp: item.timestamp,
              signature: item.signature
            });
          }
        } catch (_) {
          remainingQueue.push({
            id: item.id,
            payload: item.payload,
            timestamp: item.timestamp,
            signature: item.signature
          });
        }
      }

      writeLocalQueue(remainingQueue);
      if (syncedCount > 0 && !options.silent && typeof global.showGlobalAlert === 'function') {
        global.showGlobalAlert(`Synced ${syncedCount} offline attendance session(s) to server! ✅`);
      }

      return { synced: syncedCount, remaining: remainingQueue.length };
    })();

    try {
      return await _syncPromise;
    } finally {
      _syncPromise = null;
    }
  }

  async function getPendingCount() {
    const queue = await getMergedQueue();
    writeLocalQueue(queue.map((item) => ({
      id: item.id,
      payload: item.payload,
      timestamp: item.timestamp,
      signature: item.signature
    })));
    return queue.length;
  }

  async function exportBackupFile() {
    const queue = await getMergedQueue();
    if (!queue.length) return { exported: 0 };

    const bundle = {
      format: 'smartattend-offline-backup-v1',
      exportedAt: new Date().toISOString(),
      signer: getStored('userEmail'),
      sessions: queue.map((item) => ({
        timestamp: item.timestamp,
        signature: item.signature,
        payload: item.payload
      }))
    };

    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartattend-offline-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { exported: queue.length };
  }

  async function importBackupFile(fileText) {
    const parsed = JSON.parse(fileText);
    const sessions = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.sessions) ? parsed.sessions : []);

    if (!sessions.length) {
      throw new Error('No offline attendance sessions found in backup file.');
    }

    const current = readLocalQueue().filter((item) => isFresh(item.timestamp));
    const knownSigs = new Set(current.map((item) => item.signature));
    let added = 0;

    for (const s of sessions) {
      const payload = s.payload || s;
      const timestamp = s.timestamp || payload?._offlineMeta?.timestamp;
      const signature = s.signature || payload?._offlineMeta?.signature;
      if (!payload || !timestamp || !signature || !isFresh(timestamp) || knownSigs.has(signature)) {
        continue;
      }
      if (!payload._offlineMeta) {
        payload._offlineMeta = { timestamp, signature };
      }
      const entry = { id: signature, payload, timestamp, signature };
      current.push(entry);
      knownSigs.add(signature);
      await idbPut(STORE_QUEUE, {
        id: signature,
        url: (global.SMART_ATTEND_CONFIG && global.SMART_ATTEND_CONFIG.SCRIPT_URL) || '',
        headers: { 'Content-Type': 'application/json' },
        payload,
        timestamp,
        signature
      });
      added++;
    }

    writeLocalQueue(current);
    const syncResult = await syncAll({ silent: true });
    return { imported: added, ...syncResult };
  }

  // Reconcile localStorage if Service Worker notifies us of a background sync
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'OFFLINE_ITEM_SYNCED' && event.data.signature) {
        const filtered = readLocalQueue().filter((item) => item.signature !== event.data.signature);
        writeLocalQueue(filtered);
      }
    });
  }

  global.SmartAttendOfflineQueue = {
    enqueue,
    syncAll,
    getPendingCount,
    ensureOfflineKey,
    exportBackupFile,
    importBackupFile
  };
})(window);
