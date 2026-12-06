import type { Metadata } from 'next';
import './globals.css';
import '../components/ui/base.css';
import '../components/ui/domain.css';
import '../components/ui/utility.css';
import '../components/site-chrome.css';
import { SiteFooter, SiteNav } from '../components/SiteChrome';
import { publicApiBase } from '../lib/public-api';

export const metadata: Metadata = {
  // Open Graph image links must be absolute: the public site, not the host that rendered the page (BMC-42).
  metadataBase: new URL(publicApiBase),
  title: 'BuyMyChat',
  description: 'Buy what other developers\' coding-agent chats learned: one Ask, a Pack or the Chats.',
  icons: { icon: '/brand/favicon.svg', apple: '/brand/app-icon.svg' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><SiteNav /><div className="siteContent">{children}</div><SiteFooter /></body></html>;
}
