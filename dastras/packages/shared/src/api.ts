/** Shape of every API error response (§22 conventions). */
export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  db: 'ok' | 'error';
  redis: 'ok' | 'error';
  time: string;
}

export const API_PREFIX = '/api/v1';
