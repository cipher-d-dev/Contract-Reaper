/**
 * OpenAPI analysis: collect evidence, then propose invariant candidates
 * from deterministic templates. Source-code evidence is future work.
 *
 * Every evidence item points at a real line in the file it was read from.
 */
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node, type YAMLMap } from 'yaml';
import { Evidence, Invariant, type Endpoint } from '@contractreaper/contracts';

export class AnalysisError extends Error {}

export interface AnalysedEndpoint {
  endpoint: Endpoint;
  operationId?: string;
  summary?: string;
}

export interface Analysis {
  endpoints: AnalysedEndpoint[];
  evidence: Evidence[];
  candidates: Invariant[];
  /** Things the analyser saw but could not use, e.g. an unresolvable $ref. */
  warnings: string[];
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
const DEBIT_WORDS = /withdraw|debit|pay|spend|charge|purchase/i;
const AMOUNT = /^amount$/i;
const FROM = /^from/i;
const TO = /^to/i;

interface Ctx {
  file: string;
  text: string[];
  lines: LineCounter;
  root: YAMLMap;
  warnings: string[];
}

/** 1-based line and dedented source text of a node (or key-value pair from `keyNode` to `valueNode`). */
function locate(ctx: Ctx, start: Node, end: Node = start, maxLines = 8): { line: number; snippet: string } {
  const from = start.range?.[0] ?? 0;
  const to = end.range?.[1] ?? from;
  const first = ctx.lines.linePos(from).line;
  const last = Math.max(first, ctx.lines.linePos(Math.max(from, to - 1)).line);
  const raw = ctx.text.slice(first - 1, Math.min(last, first - 1 + maxLines)).filter((l) => l.trim() !== '');
  const indent = Math.min(...raw.map((l) => l.length - l.trimStart().length));
  return { line: first, snippet: raw.map((l) => l.slice(indent)).join('\n') };
}

function get(map: unknown, key: string): unknown {
  return isMap(map) ? map.get(key, true) : undefined;
}

function str(node: unknown): string | undefined {
  return isScalar(node) && typeof node.value === 'string' ? node.value : undefined;
}

/** Follows a local $ref like '#/components/schemas/Wallet'. */
function deref(ctx: Ctx, node: unknown, depth = 0): unknown {
  const ref = str(get(node, '$ref'));
  if (!ref) return node;
  if (depth > 10 || !ref.startsWith('#/')) {
    ctx.warnings.push(`${ctx.file}: cannot follow $ref ${ref}`);
    return undefined;
  }
  let cur: unknown = ctx.root;
  for (const part of ref.slice(2).split('/')) cur = get(cur, part.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (cur === undefined) ctx.warnings.push(`${ctx.file}: $ref ${ref} points nowhere`);
  return deref(ctx, cur, depth + 1);
}

function properties(ctx: Ctx, schema: unknown): Array<{ name: string; key: Node; value: unknown }> {
  const props = deref(ctx, get(deref(ctx, schema), 'properties'));
  if (!isMap(props)) return [];
  return props.items.flatMap((pair) => {
    const name = isScalar(pair.key) ? String(pair.key.value) : undefined;
    return name && pair.key ? [{ name, key: pair.key as Node, value: deref(ctx, pair.value) }] : [];
  });
}

function requiredNames(ctx: Ctx, schema: unknown): string[] {
  const req = get(deref(ctx, schema), 'required');
  return isSeq(req) ? req.items.flatMap((i) => (isScalar(i) ? [String(i.value)] : [])) : [];
}

function slug(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

export function analyseOpenApi(file: string, source: string): Analysis {
  const lines = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lines, keepSourceTokens: false });
  if (doc.errors.length > 0) throw new AnalysisError(`${file} is not valid YAML or JSON: ${doc.errors[0]!.message}`);
  const root = doc.contents;
  if (!isMap(root)) throw new AnalysisError(`${file} is not an OpenAPI document (expected a mapping at the top level).`);
  const versionNode = root.get('openapi', true);
  const version = isScalar(versionNode) ? String(versionNode.value) : '';
  if (!/^3\./.test(version)) throw new AnalysisError(`${file} is not an OpenAPI 3.x document (openapi: ${version || 'missing'}).`);
  const paths = root.get('paths', true);
  if (!isMap(paths)) throw new AnalysisError(`${file} has no paths.`);

  const ctx: Ctx = { file, text: source.split('\n'), lines, root, warnings: [] };
  const endpoints: AnalysedEndpoint[] = [];
  const evidence: Evidence[] = [];
  const candidates: Invariant[] = [];
  const add = (e: Evidence) => {
    evidence.push(Evidence.parse(e));
    return e.id;
  };

  // A balance-like field with minimum: 0 anywhere in the document.
  const balanceEvidence: string[] = [];
  const visit = (node: unknown) => {
    if (isMap(node)) {
      for (const pair of node.items) {
        const key = isScalar(pair.key) ? String(pair.key.value) : '';
        if (/balance/i.test(key) && isMap(pair.value)) {
          const min = pair.value.get('minimum', true);
          if (isScalar(min) && min.value === 0 && balanceEvidence.length === 0) {
            balanceEvidence.push(
              add({ id: `ev_openapi_${slug(key)}_min0`, kind: 'non_negative_field', source: 'openapi', file, ...locate(ctx, pair.key as Node, pair.value as Node) }),
            );
          }
        }
        visit(pair.value);
      }
    } else if (isSeq(node)) node.items.forEach(visit);
  };
  visit(root);

  for (const pathPair of paths.items) {
    const path = isScalar(pathPair.key) ? String(pathPair.key.value) : undefined;
    const item = deref(ctx, pathPair.value);
    if (!path || !isMap(item)) continue;
    for (const method of METHODS) {
      const op = item.get(method, true);
      if (!isMap(op)) continue;
      const endpoint = `${method.toUpperCase()} ${path}` as Endpoint;
      const operationId = str(op.get('operationId', true));
      const summary = str(op.get('summary', true));
      endpoints.push({ endpoint, ...(operationId ? { operationId } : {}), ...(summary ? { summary } : {}) });
      if (method !== 'post') continue;
      const name = slug(operationId ?? path.split('/').filter((s) => s && !s.startsWith('{')).at(-1) ?? method);

      // Idempotency-Key header.
      const seqItems = (node: unknown): unknown[] => (isSeq(node) ? node.items : []);
      const params = [...seqItems(get(item, 'parameters')), ...seqItems(op.get('parameters', true))];
      for (const raw of params) {
        const p = deref(ctx, raw);
        const pname = str(get(p, 'name'));
        if (str(get(p, 'in')) === 'header' && pname && /idempotency/i.test(pname)) {
          const id = add({ id: `ev_openapi_${name}_idem`, kind: 'idempotency_header', source: 'openapi', file, ...locate(ctx, p as Node, p as Node, 4), endpoint });
          candidates.push(
            Invariant.parse({
              id: `inv_idem_${name}`,
              family: 'idempotency',
              endpoint,
              header: pname,
              repeats: 2,
              title: `A retried ${name.replace(/_/g, ' ')} applies once`,
              plainEnglish: `Sending the same request to ${endpoint} twice with one ${pname} must apply it once and return the first response.`,
              evidenceIds: [id],
              confidence: 'high',
              origin: 'template',
              status: 'candidate',
            }),
          );
        }
      }

      // Request body shape.
      const schema = get(get(get(deref(ctx, op.get('requestBody', true)), 'content'), 'application/json'), 'schema');
      const props = properties(ctx, schema);
      const amount = props.find((p) => AMOUNT.test(p.name));
      const from = props.find((p) => FROM.test(p.name));
      const to = props.find((p) => TO.test(p.name));
      const required = requiredNames(ctx, schema);

      if (amount && from && to && required.includes(from.name) && required.includes(to.name)) {
        const resolved = deref(ctx, schema) as Node;
        const id = add({ id: `ev_openapi_${name}_shape`, kind: 'transfer_shape', source: 'openapi', file, ...locate(ctx, resolved, resolved, 6), endpoint });
        candidates.push(
          Invariant.parse({
            id: `inv_conservation_${name}`,
            family: 'transfer_conservation',
            endpoint,
            fromField: from.name,
            toField: to.name,
            amountField: amount.name,
            title: 'Transfers never create or destroy money',
            plainEnglish: 'The total across all wallets stays the same after any transfer, even one that fails halfway.',
            evidenceIds: [id],
            confidence: 'high',
            origin: 'template',
            status: 'candidate',
          }),
        );
        if (balanceEvidence.length > 0) {
          candidates.push(
            Invariant.parse({
              id: `inv_nonneg_${name}`,
              family: 'non_negative_balance',
              endpoint,
              field: 'balance',
              concurrency: 2,
              title: 'Transfers never overdraw the sender',
              plainEnglish: 'Two transfers out of one wallet at the same time must not take its balance below zero.',
              evidenceIds: [...balanceEvidence, id],
              confidence: 'medium',
              origin: 'template',
              status: 'candidate',
            }),
          );
        }
      } else if (amount && path.includes('{') && DEBIT_WORDS.test(`${path} ${operationId ?? ''}`) && balanceEvidence.length > 0) {
        candidates.push(
          Invariant.parse({
            id: `inv_nonneg_${name}`,
            family: 'non_negative_balance',
            endpoint,
            field: 'balance',
            concurrency: 2,
            title: 'Balance never goes below zero',
            plainEnglish: `Two ${name.replace(/_/g, ' ')} requests at the same time must not spend money the wallet does not have.`,
            evidenceIds: [...balanceEvidence],
            confidence: 'high',
            origin: 'template',
            status: 'candidate',
          }),
        );
      }
    }
  }

  if (candidates.length === 0) {
    ctx.warnings.push(`${file}: no balance, idempotency or transfer patterns found, so no invariants were proposed.`);
  }
  return { endpoints, evidence, candidates, warnings: ctx.warnings };
}
