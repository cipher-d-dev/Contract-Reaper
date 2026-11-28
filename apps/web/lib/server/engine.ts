/**
 * The engine and the sample API are loaded by Node at request time, not
 * bundled: they use a native SQLite module, spawn a tsx worker and run
 * fast-check. They are workspace symlinks, so `serverExternalPackages`
 * does not apply to them, and the ignore comments are what keep the
 * bundler out.
 */
type Core = typeof import('@contractreaper/core');
type WalletApi = typeof import('@contractreaper/wallet-api');

let core: Promise<Core> | undefined;
let walletApi: Promise<WalletApi> | undefined;

const CORE = '@contractreaper/core';
const WALLET_API = '@contractreaper/wallet-api';

export const loadCore = (): Promise<Core> => (core ??= import(/* turbopackIgnore: true */ /* webpackIgnore: true */ CORE) as Promise<Core>);
export const loadWalletApi = (): Promise<WalletApi> =>
  (walletApi ??= import(/* turbopackIgnore: true */ /* webpackIgnore: true */ WALLET_API) as Promise<WalletApi>);
