import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import type { RequestHandler } from '@contractreaper/contracts';

export interface InjectRequest {
  method: string;
  path: string;
  headers?: Record<string, string> | undefined;
  body?: unknown;
}

export interface InjectResponse {
  status: number;
  body: unknown;
}

/**
 * Sends a request to a handler in-process, with no socket and no network I/O.
 *
 * Builds a real IncomingMessage and ServerResponse, so Express can swap in its
 * own prototypes as usual, and captures the response by overriding write/end
 * on the instance. Because nothing waits on I/O, a run's interleaving depends
 * only on the scheduler, which is what makes a seed replay exactly.
 *
 * (light-my-request is not used: on an Express app it rewrites Express's
 * shared request prototype, which breaks real HTTP servers in the process.)
 */
export function inject(handler: RequestHandler, request: InjectRequest): Promise<InjectResponse> {
  return new Promise((resolve, reject) => {
    const req = new IncomingMessage(new Socket());
    const payload = request.body === undefined ? undefined : Buffer.from(JSON.stringify(request.body));
    req.method = request.method;
    req.url = request.path;
    req.httpVersion = '1.1';
    req.httpVersionMajor = 1;
    req.httpVersionMinor = 1;
    req.headers = Object.fromEntries(Object.entries(request.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (payload) {
      req.headers['content-type'] = 'application/json';
      req.headers['content-length'] = String(payload.length);
    }

    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    const add = (chunk: unknown) => {
      if (typeof chunk === 'string' || chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk));
    };
    res.write = ((chunk: unknown) => {
      add(chunk);
      return true;
    }) as typeof res.write;
    res.end = ((chunk?: unknown) => {
      add(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      let body: unknown = text;
      if (String(res.getHeader('content-type') ?? '').includes('json')) {
        try {
          body = JSON.parse(text);
        } catch {
          // leave as text
        }
      }
      resolve({ status: res.statusCode, body });
      return res;
    }) as typeof res.end;

    try {
      handler(req, res);
    } catch (err) {
      reject(err);
      return;
    }
    if (payload) req.push(payload);
    req.push(null);
  });
}
