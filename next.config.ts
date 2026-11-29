import type { NextConfig } from 'next';

const STRICT_LOCAL_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ') + ';';

const isStaticExport = process.env.STATIC_EXPORT === '1';
const basePath = isStaticExport ? process.env.NEXT_PUBLIC_BASE_PATH ?? '' : '';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  ...(isStaticExport
    ? {
        output: 'export',
        basePath,
        assetPrefix: basePath ? `${basePath}/` : undefined,
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {
        serverExternalPackages: ['better-sqlite3'],
        async headers() {
          return [
            {
              source: '/(.*)',
              headers: [
                {
                  key: 'Content-Security-Policy',
                  value: STRICT_LOCAL_CSP,
                },
                {
                  key: 'X-Content-Type-Options',
                  value: 'nosniff',
                },
                {
                  key: 'Referrer-Policy',
                  value: 'no-referrer',
                },
                {
                  key: 'Permissions-Policy',
                  value: 'geolocation=(), microphone=(), camera=()',
                },
              ],
            },
          ];
        },
      }),
};

export default nextConfig;
