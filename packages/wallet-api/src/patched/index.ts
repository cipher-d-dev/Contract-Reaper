import type { VariantHandlers } from '../handlers.js';
import { deposit } from './deposit.js';
import { transfer } from './transfer.js';
import { withdraw } from './withdraw.js';

export const patched: VariantHandlers = { withdraw, deposit, transfer };
