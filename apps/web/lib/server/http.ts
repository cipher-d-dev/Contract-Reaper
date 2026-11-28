import type { z } from 'zod';
import { ApiError } from '@contractreaper/contracts';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly next?: string,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

export function errorResponse(status: number, code: string, message: string, next?: string): Response {
  const body: ApiError = { error: { code, message, ...(next ? { next } : {}) } };
  return json(body, status);
}

/** Parses and validates a JSON body against a contracts schema. */
export async function readBody<T>(req: Request, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
  const text = await req.text();
  if (text.length > 256 * 1024) throw new HttpError(413, 'body_too_large', 'The request body is larger than 256 KB.');
  let raw: unknown;
  try {
    raw = text.trim() === '' ? {} : JSON.parse(text);
  } catch {
    throw new HttpError(400, 'invalid_json', 'The request body is not valid JSON.');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? ` at ${issue.path.join('.')}` : '';
    throw new HttpError(400, 'invalid_body', `The request body is not valid${where}: ${issue?.message ?? 'unknown problem'}.`);
  }
  return parsed.data;
}
