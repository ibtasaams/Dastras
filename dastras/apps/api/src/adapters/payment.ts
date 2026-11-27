import type { Paisa } from '@dastras/shared';

/**
 * PaymentAdapter (§22). The demo uses MockWallet (Phase 1); a licensed payment partner
 * replaces it later without touching the ledger.
 */
export interface ChargeResult {
  ok: boolean;
  providerRef: string | null;
  failureCode?: 'INSUFFICIENT_FUNDS' | 'PROVIDER_ERROR';
  failureMessage?: string;
}

export interface PayoutResult {
  ok: boolean;
  providerRef: string | null;
  failureMessage?: string;
}

export interface PaymentAdapter {
  /** Charge the payer. Must be idempotent on idemKey: a repeat returns the first result. */
  charge(payerId: string, amount: Paisa, idemKey: string): Promise<ChargeResult>;
  /** Refund to the original method (credits are a ledger-only concept). */
  refund(payerId: string, amount: Paisa, idemKey: string): Promise<ChargeResult>;
  /** Send money to a Tasker's payout method. */
  payout(taskerId: string, amount: Paisa, idemKey: string): Promise<PayoutResult>;
  /** Demo-only: the mock wallet balance shown on S14. */
  balance(userId: string): Promise<Paisa>;
}
