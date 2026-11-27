import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { logger } from '../lib/logger';

/** Typed business error. `status` is the HTTP code the route returns. */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export const notFound: RequestHandler = (req, _res, next) => {
  next(new DomainError('NOT_FOUND', `No route for ${req.method} ${req.path}`, 404));
};

/** Central error handler: always { error: { code, message } }, never a stack trace. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  void _next;
  if (err instanceof DomainError) {
    res
      .status(err.status)
      .json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(422).json({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Please check the highlighted fields.',
        details: err.flatten(),
      },
    });
    return;
  }
  const raw = (err ?? {}) as { status?: unknown; message?: unknown };
  const status =
    typeof raw.status === 'number' && raw.status >= 400 && raw.status < 500 ? raw.status : 500;
  if (status >= 500) logger.error({ err, reqId: req.id }, 'unhandled error');
  res.status(status).json({
    error:
      status === 500
        ? { code: 'INTERNAL', message: 'Something went wrong. Please try again.' }
        : { code: 'BAD_REQUEST', message: String(raw.message ?? 'Bad request') },
  });
};
