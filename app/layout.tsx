import './globals.css';
import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'GOYEWEB3 Business Hub',
  description: 'AI + Web3 Infrastructure - Build the Business of Tomorrow',
  icons: {
    icon: '/favicon.png',
    shortcut: '/favicon.png',
    apple: '/favicon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script src="https://sdk.minepi.com/pi-sdk.js"></script>
      </head>
      <body
        style={{ backgroundColor: '#060B18', color: '#f1f5f9', margin: 0 }}
        className="bg-[#060B18] text-slate-100 antialiased leading-relaxed tracking-normal"
      >
        {children}
      </body>
    </html>
  );
}
