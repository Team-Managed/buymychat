import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function KitPage() {
  if (process.env.BUYMYCHAT_LOCAL !== '1') notFound();
  return null;
}
