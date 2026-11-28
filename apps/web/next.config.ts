import type { NextConfig } from 'next';

const config: NextConfig = {
  // The engine and the sample API run in Node at request time: a native
  // SQLite module, a child-process worker and fast-check. Load them from
  // node_modules instead of bundling them.
  serverExternalPackages: ['@contractreaper/core', '@contractreaper/wallet-api', 'better-sqlite3', 'fast-check', 'tsx'],
};

export default config;
