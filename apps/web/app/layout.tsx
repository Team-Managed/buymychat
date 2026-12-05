import type { Metadata } from 'next';
import './globals.css';
import '../components/ui/base.css';
import '../components/ui/domain.css';
import '../components/ui/utility.css';

export const metadata: Metadata = {
  title: 'BuyMyChat',
  description: 'Knowledge from build chats, one useful slice at a time.',
  icons: { icon: '/brand/favicon.svg', apple: '/brand/app-icon.svg' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
