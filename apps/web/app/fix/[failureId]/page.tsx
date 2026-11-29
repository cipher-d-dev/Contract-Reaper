import { Fix } from '@/components/Fix';

export default async function FixPage({ params }: { params: Promise<{ failureId: string }> }) {
  const { failureId } = await params;
  return <Fix failureId={decodeURIComponent(failureId)} />;
}
