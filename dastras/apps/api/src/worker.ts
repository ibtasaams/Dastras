/**
 * Background worker (outbox delivery + BullMQ jobs). The outbox poller lands in Phase 6 and
 * the §20 timers in Phase 8. For now it only starts, so `pnpm dev` runs the full process set.
 */
import { logger } from './lib/logger';

logger.info('worker started (outbox + jobs arrive in Phases 6 and 8)');
setInterval(() => undefined, 60_000);
