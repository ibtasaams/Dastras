import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * StorageAdapter (§22). Public files (task photos, avatars) are served by URL.
 * Private files (CNIC, dispute evidence) live in a separate store and are never served
 * publicly: only a signed admin-only route can read them.
 */
export type Visibility = 'public' | 'private';

export interface StoredFile {
  key: string;
  /** Public URL for public files; null for private ones. */
  url: string | null;
}

export interface StorageAdapter {
  put(visibility: Visibility, data: Buffer, ext: string): Promise<StoredFile>;
  readPrivate(key: string): Promise<Buffer>;
}

/** Local disk implementation for development. */
export class LocalDiskStorage implements StorageAdapter {
  constructor(
    private readonly publicDir: string,
    private readonly privateDir: string,
    private readonly publicBaseUrl: string,
  ) {}

  async put(visibility: Visibility, data: Buffer, ext: string): Promise<StoredFile> {
    const safeExt = ext.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
    const key = `${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${safeExt}`;
    const dir = visibility === 'public' ? this.publicDir : this.privateDir;
    const full = path.join(dir, key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, data);
    return { key, url: visibility === 'public' ? `${this.publicBaseUrl}/uploads/${key}` : null };
  }

  async readPrivate(key: string): Promise<Buffer> {
    const full = path.resolve(this.privateDir, key);
    if (!full.startsWith(path.resolve(this.privateDir))) throw new Error('Invalid key');
    return readFile(full);
  }
}
