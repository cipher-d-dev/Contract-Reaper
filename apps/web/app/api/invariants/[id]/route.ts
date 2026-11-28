import { patchInvariant } from '@/lib/server/handlers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return patchInvariant(req, (await params).id);
}
