import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'BuyMyChat',
  description: 'Knowledge from build chats, one useful slice at a time.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
