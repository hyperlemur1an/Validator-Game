import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'VALIDATOR_LIFE // Ethereum Protocol Simulator & Game',
  description:
    'Local-only interactive Ethereum Proof-of-Stake validator simulator covering consensus, LMD-GHOST fork choice, Casper FFG finality, slashing, Pectra EIP-7251 compounding, and Fusaka PeerDAS.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-crt-canvas text-crt-body font-mono antialiased selection:bg-crt-phosphor selection:text-crt-canvas">
        {children}
      </body>
    </html>
  );
}
