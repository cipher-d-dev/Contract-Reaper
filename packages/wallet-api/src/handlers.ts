import type { AppContext, Result } from './context.js';

export interface TransferInput {
  fromWalletId: string;
  toWalletId: string;
  amount: number;
}

/** The three operations that differ between the vulnerable and patched variants. */
export interface VariantHandlers {
  withdraw(ctx: AppContext, walletId: string, amount: number): Promise<Result>;
  deposit(ctx: AppContext, walletId: string, amount: number, idempotencyKey: string | undefined): Promise<Result>;
  transfer(ctx: AppContext, input: TransferInput): Promise<Result>;
}
