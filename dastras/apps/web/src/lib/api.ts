import { API_PREFIX, type ApiErrorBody } from '@dastras/shared';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Error thrown for any non-2xx API response, carrying the server's { code, message }. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type TokenGetter = () => string | null;
type Refresher = () => Promise<string | null>;
let getAccessToken: TokenGetter = () => null;
let refresher: Refresher | null = null;
let inflightRefresh: Promise<string | null> | null = null;

/** The auth provider registers how to read the in-memory access token and how to refresh it. */
export function registerAuth(get: TokenGetter, refresh: Refresher): void {
  getAccessToken = get;
  refresher = refresh;
}

/** One refresh at a time, shared by every request that hit a 401. */
function refreshOnce(): Promise<string | null> {
  if (!refresher) return Promise.resolve(null);
  inflightRefresh ??= refresher().finally(() => {
    inflightRefresh = null;
  });
  return inflightRefresh;
}

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Sent as the Idempotency-Key header (money endpoints, CLAUDE.md rule 4). */
  idempotencyKey?: string;
  /** Internal: set on the retry after a token refresh. */
  _retried?: boolean;
}

export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const headers = new Headers(opts.headers);
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  if (opts.body !== undefined && !isForm) headers.set('Content-Type', 'application/json');
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (opts.idempotencyKey) headers.set('Idempotency-Key', opts.idempotencyKey);

  let res: Response;
  try {
    res = await fetch(`${API_URL}${API_PREFIX}${path}`, {
      ...opts,
      headers,
      credentials: 'include',
      body:
        opts.body === undefined
          ? undefined
          : isForm
            ? (opts.body as FormData)
            : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Can’t reach Dastras right now. Check your connection.');
  }

  if (res.status === 401 && token && !opts._retried && !path.startsWith('/auth/')) {
    const fresh = await refreshOnce();
    if (fresh) return api<T>(path, { ...opts, _retried: true });
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const err = (data as ApiErrorBody | undefined)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'UNKNOWN',
      err?.message ?? 'Something went wrong. Please try again.',
      err?.details,
    );
  }
  return data as T;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}

/** Upload one image (already compressed client-side). Returns its public URL. */
export async function uploadImage(file: Blob, filename = 'photo.jpg'): Promise<string> {
  const form = new FormData();
  form.append('file', file, filename);
  const { url } = await api<{ url: string }>('/uploads', { method: 'POST', body: form });
  return url;
}

/** The current in-memory access token (for the socket handshake). */
export function currentAccessToken(): string | null {
  return getAccessToken();
}

/** Upload a private document (CNIC, certificate, dispute evidence). Returns a storage key, never a URL. */
export async function uploadPrivate(file: Blob, filename = 'document.jpg'): Promise<string> {
  const form = new FormData();
  form.append('file', file, filename);
  const { key } = await api<{ key: string }>('/uploads/private', { method: 'POST', body: form });
  return key;
}
