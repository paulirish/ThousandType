// IndexedDB caching helper for patched fonts
const DB_NAME = 'ThousandTypeCache';
const STORE_NAME = 'fonts';
const DB_VERSION = 1;

let dbPromise = null;

function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'url' });
        }
      };
      request.onsuccess = (event) => {
        const db = event.target.result;
        if (typeof db.onclose === 'undefined' || db.onclose === null) {
          db.onclose = () => { dbPromise = null; };
        }
        resolve(db);
      };
      request.onerror = (event) => {
        dbPromise = null;
        reject(event.target.error);
      };
    });
  }
  return dbPromise;
}

async function getCachedFont(url) {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readonly');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(url);
      request.onsuccess = () => {
        const result = request.result;
        if (result) {
          updateTimestamp(url);
          resolve(result.patchedBuffer);
        } else {
          resolve(null);
        }
      };
      request.onerror = () => reject(request.error);
    });
  } catch (error) {
    console.error('IndexedDB get failed:', error);
    return null;
  }
}

async function updateTimestamp(url) {
  try {
    const db = await openDB();
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const getRequest = store.get(url);
    getRequest.onsuccess = () => {
      const data = getRequest.result;
      if (data) {
        data.timestamp = Date.now();
        store.put(data);
      }
    };
  } catch (e) {
    // Ignore timestamp update errors
  }
}

const MAX_CACHE_ITEMS = 50;

async function cacheFont(url, patchedBuffer) {
  try {
    const db = await openDB();
    await purgeOldEntries(db);

    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.put({
        url,
        patchedBuffer,
        timestamp: Date.now()
      });
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch (error) {
    console.error('IndexedDB put failed:', error);
  }
}

async function purgeOldEntries(db) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const countRequest = store.count();

    countRequest.onsuccess = () => {
      if (countRequest.result >= MAX_CACHE_ITEMS) {
        // Get all entries to sort by timestamp
        // Note: For 50 items, this is fine. For larger caches, an index would be better.
        const getAllRequest = store.getAll();
        getAllRequest.onsuccess = () => {
          const items = getAllRequest.result;
          items.sort((a, b) => a.timestamp - b.timestamp);

          // Delete the oldest 10% or at least 1 to make room
          const numToDelete = Math.max(1, Math.floor(MAX_CACHE_ITEMS * 0.1));
          for (let i = 0; i < numToDelete && i < items.length; i++) {
            store.delete(items[i].url);
          }
          resolve();
        };
        getAllRequest.onerror = () => reject(getAllRequest.error);
      } else {
        resolve();
      }
    };
    countRequest.onerror = () => reject(countRequest.error);
  });
}

module.exports = {
  getCachedFont,
  cacheFont
};
