// Всё хранится только на устройстве: история чата и полученные файлы (IndexedDB).
const open = new Promise((resolve, reject) => {
  const req = indexedDB.open('krumpet', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('messages', { keyPath: 'id' });
    req.result.createObjectStore('files', { keyPath: 'id' });
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function run(store, mode, action) {
  const db = await open;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const put = (store, value) => run(store, 'readwrite', (s) => s.put(value));
export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const all = (store) => run(store, 'readonly', (s) => s.getAll());
export const clear = (store) => run(store, 'readwrite', (s) => s.clear());
