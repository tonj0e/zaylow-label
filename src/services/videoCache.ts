/** Keeps each packing video on the phone or computer that recorded it, so it can be sent again without any Google sign-in. */
const DB = 'zaylow-packing-videos';
const STORE = 'v';

const open = () => new Promise<IDBDatabase>((resolve, reject) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

export const VideoCache = {
  async put(orderId: string, blob: Blob): Promise<void> {
    try {
      const db = await open();
      await new Promise<void>((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(blob, orderId); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
    } catch { /* the video still works from memory */ }
  },
  async get(orderId: string): Promise<Blob | null> {
    try {
      const db = await open();
      return await new Promise<Blob | null>((res) => { const q = db.transaction(STORE).objectStore(STORE).get(orderId); q.onsuccess = () => res((q.result as Blob) || null); q.onerror = () => res(null); });
    } catch { return null; }
  },
};
