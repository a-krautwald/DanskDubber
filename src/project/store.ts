/**
 * Autosave in the browser's private storage. Stems are copied there when loaded, so a session
 * survives a closed tab, and moving the original files does no harm. Only one tab may use it.
 */
export class Store {
  private root: FileSystemDirectoryHandle;
  /** Copies made since the page opened that no saved session mentions yet. The tidying must leave them alone. */
  private young = new Set<string>();
  private last: Promise<unknown> = Promise.resolve();
  private constructor(root: FileSystemDirectoryHandle) { this.root = root; }

  static async open(): Promise<Store | null> {
    try {
      const mine = await new Promise<boolean>((done) => {
        void navigator.locks.request('danskdubber-session', { ifAvailable: true }, (lock) => {
          done(!!lock);
          return lock ? new Promise<void>(() => {}) : undefined; // held until the tab closes
        }).catch(() => done(false));
      });
      if (!mine) return null;
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('session', { create: true });
      void navigator.storage.persist?.();
      return new Store(root);
    } catch { return null; }
  }
  private async put(name: string, data: Blob | string) {
    const h = await this.root.getFileHandle(name, { create: true }), w = await h.createWritable();
    await w.write(data); await w.close();
    return h.getFile();
  }
  /** Returns the stored copy, to be used instead of the original. */
  async keep(b: Blob): Promise<{ key: string; blob: Blob }> {
    const key = `stem-${crypto.randomUUID()}`; this.young.add(key);
    return { key, blob: await this.put(key, b) };
  }
  async get(key: string): Promise<Blob | null> { try { return await (await this.root.getFileHandle(key)).getFile(); } catch { return null; } }
  /** One at a time, so that an older save can never finish after a newer one. */
  save(json: string, keys: Set<string>): Promise<void> { const now = this.last.then(() => this.write(json, keys)); this.last = now.catch(() => {}); return now; }
  private async write(json: string, keys: Set<string>) {
    await this.put('session.json', json); keys.forEach((k) => this.young.delete(k));
    for await (const name of (this.root as unknown as { keys(): AsyncIterable<string> }).keys()) if (name.startsWith('stem-') && !keys.has(name) && !this.young.has(name)) await this.root.removeEntry(name).catch(() => {});
  }
  async load(): Promise<string | null> { const b = await this.get('session.json'); return b && b.size ? b.text() : null; }
}
