import { logger } from '../lib/logger';

/** SmsAdapter (§22). Dev uses the console; a local SMS gateway plugs in later. */
export interface SmsAdapter {
  send(phoneE164: string, body: string): Promise<void>;
}

export class ConsoleSms implements SmsAdapter {
  readonly sent: { to: string; body: string }[] = [];

  async send(phoneE164: string, body: string): Promise<void> {
    this.sent.push({ to: phoneE164, body });
    logger.info({ to: phoneE164 }, `[SMS] ${body}`);
  }
}
