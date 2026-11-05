// One pending scan photo, kept in IndexedDB so it survives leaving the page.
const DB_NAME = 'style-ai'
const STORE = 'pending-scan'
const KEY = 'current'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const req = fn(tx.objectStore(STORE))
    tx.oncomplete = () => { db.close(); resolve(req.result) }
    tx.onerror = () => { db.close(); reject(tx.error) }
    tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

export async function putPending(blob: Blob): Promise<void> {
  try { await run('readwrite', (s) => s.put(blob, KEY)) } catch (e) { console.warn('outbox put failed', e) }
}

// Returns the saved photo and removes it from storage.
export async function takePending(): Promise<Blob | null> {
  try {
    const blob = await run<unknown>('readonly', (s) => s.get(KEY))
    if (blob instanceof Blob) {
      await run('readwrite', (s) => s.delete(KEY))
      return blob
    }
  } catch (e) {
    console.warn('outbox read failed', e)
  }
  return null
}

export async function clearPending(): Promise<void> {
  try { await run('readwrite', (s) => s.delete(KEY)) } catch { /* nothing to clear */ }
}

export async function hasPending(): Promise<boolean> {
  try {
    const n = await run<number>('readonly', (s) => s.count())
    return n > 0
  } catch {
    return false
  }
}