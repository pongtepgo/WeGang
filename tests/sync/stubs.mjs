// Stand-ins for native modules so the engine can run in plain Node.
export const files = new Map(); // uri -> { size }
export class File {
  constructor(...parts) { this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/'); }
  get exists() { return files.has(this.uri); }
  get size() { return files.get(this.uri)?.size ?? 0; }
  get name() { return this.uri.split('/').pop(); }
  get extension() { const n = this.name; const i = n.lastIndexOf('.'); return i >= 0 ? n.slice(i) : ''; }
  async bytes() { return new Uint8Array(Math.min(this.size, 16)); }
  delete() { files.delete(this.uri); }
  create() {}
  async copy() {}
  static async downloadFileAsync(url, dest, opts) { if (File.failDownloads && File.failDownloads(url)) throw new Error('Network request failed'); files.set(dest.uri, { size: 1234 }); dest.downloadedFrom = url; return dest; }
}
export class Directory {
  constructor(...parts) { this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/'); }
  get exists() { return false; }
  create() {}
  delete() {}
}
export const Paths = { document: { uri: 'DOC' }, cache: { uri: 'CACHE' } };
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
export const STORAGE_BUCKET = 'media';
