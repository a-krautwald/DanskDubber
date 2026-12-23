/**
 * Autosave in the browser's private storage. Stems are copied there when loaded, so a session
 * survives a closed tab, and moving the original files does no harm. Only one tab may use it.
 */
export class Store {
  private root: FileSystemDirectoryHandle;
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
    const key = `stem-${crypto.randomUUID()}`;
    return { key, blob: await this.put(key, b) };
  }
  async get(key: string): Promise<Blob | null> { try { return await (await this.root.getFileHandle(key)).getFile(); } catch { return null; } }
  async save(json: string, keys: Set<string>) {
    await this.put('session.json', json);
    for await (const name of (this.root as unknown as { keys(): AsyncIterable<string> }).keys()) if (name.startsWith('stem-') && !keys.has(name)) await this.root.removeEntry(name).catch(() => {});
  }
  async load(): Promise<string | null> { const b = await this.get('session.json'); return b && b.size ? b.text() : null; }
}
