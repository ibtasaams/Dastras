import { pino } from 'pino';

const level = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info');

export const logger = pino({
  level,
  redact: ['req.headers.authorization', 'req.headers.cookie', '*.otp', '*.token'],
  ...(process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test'
    ? { transport: { target: 'pino-pretty', options: { colorize: true, singleLine: true } } }
    : {}),
});
