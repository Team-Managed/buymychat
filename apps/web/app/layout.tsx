import type { Metadata } from 'next';
import './globals.css';
import '../components/ui/base.css';
import '../components/ui/domain.css';
import '../components/ui/utility.css';
import '../components/site-chrome.css';
import { SiteFooter, SiteNav } from '../components/SiteChrome';

export const metadata: Metadata = {
  title: 'BuyMyChat',
  description: 'Knowledge from build chats, one useful slice at a time.',
  icons: { icon: '/brand/favicon.svg', apple: '/brand/app-icon.svg' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><SiteNav /><div className="siteContent">{children}</div><SiteFooter /></body></html>;
}
