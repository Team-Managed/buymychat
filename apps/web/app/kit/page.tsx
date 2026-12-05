import { notFound } from 'next/navigation';
import KitDemo from './kit-demo';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'UI kit · BuyMyChat' };

export default function KitPage() {
  if (process.env.BUYMYCHAT_LOCAL !== '1') notFound();
  return <KitDemo />;
}
