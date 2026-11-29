import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'VALIDATOR_LIFE // Ethereum Protocol Simulator & Game',
  description:
    'Local-only interactive Ethereum Proof-of-Stake validator simulator covering consensus, LMD-GHOST fork choice, Casper FFG finality, slashing, Pectra EIP-7251 compounding, and Fusaka PeerDAS.',
};

const STATIC_CSP_META = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ') + ';';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const isStatic = process.env.NEXT_PUBLIC_STATIC_MODE === '1';

  return (
    <html lang="en" className="dark">
      <head>
        {isStatic && (
          <meta httpEquiv="Content-Security-Policy" content={STATIC_CSP_META} />
        )}
      </head>
      <body className="min-h-screen bg-crt-canvas text-crt-body font-mono antialiased selection:bg-crt-phosphor selection:text-crt-canvas">
        {children}
      </body>
    </html>
  );
}
