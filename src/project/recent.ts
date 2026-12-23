/** The user's own saved projects. Only a pointer to each file is kept, never a copy, so the list costs no space. */
export interface Recent { id: number; name: string; when: number; handle: FileSystemFileHandle }

const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('danskdubber', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('recent', { keyPath: 'id', autoIncrement: true });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((ok, no) => { const r = f(db.transaction('recent', mode).objectStore('recent')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { db.close(); }
}
/** Newest first. Empty where the browser cannot remember files. */
export async function recents(): Promise<Recent[]> { try { return (await run<Recent[]>('readonly', (s) => s.getAll())).sort((a, b) => b.when - a.when); } catch { return []; } }
export async function forget(id: number) { try { await run('readwrite', (s) => s.delete(id)); } catch { /* nothing to forget */ } }
export async function remember(handle: FileSystemFileHandle) {
  try {
    const list = await recents();
    for (const r of list) if (await handle.isSameEntry(r.handle)) await forget(r.id);
    await run('readwrite', (s) => s.add({ name: handle.name.replace(/\.dub$/i, ''), when: Date.now(), handle }));
    for (const r of list.slice(29)) await forget(r.id);
  } catch { /* the project is saved either way */ }
}
/** The file behind an entry, asking for permission if the browser wants that. */
export async function reopen(r: Recent): Promise<File> {
  const h = r.handle as FileSystemFileHandle & { queryPermission?(o: object): Promise<string>; requestPermission?(o: object): Promise<string> };
  if (h.queryPermission && await h.queryPermission({ mode: 'read' }) !== 'granted' && await h.requestPermission!({ mode: 'read' }) !== 'granted') throw new Error('Chrome was not allowed to open the file.');
  return h.getFile();
}
