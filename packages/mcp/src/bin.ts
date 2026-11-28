#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';

const { values } = parseArgs({ options: { workspace: { type: 'string' } } });
const server = createServer(values.workspace ?? process.cwd());
await server.connect(new StdioServerTransport());
// Never write to stdout here: it carries the MCP protocol.
console.error(`contractreaper MCP server ready (workspace ${values.workspace ?? process.cwd()})`);
