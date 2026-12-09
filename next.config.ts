import type { NextConfig } from 'next';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const isDev = process.env.NODE_ENV !== 'production';

// Baseline security headers. A nonce-based CSP is planned for Stage 4
// hardening; until then inline scripts required by Next.js are allowed.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseUrl}`.trim(),
  "font-src 'self'",
  `connect-src 'self' ${supabaseUrl}`.trim(),
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  // Cache Components is deliberately OFF: every page in this portal is
  // per-user and tenant-scoped, so nothing should be cached across requests.
  cacheComponents: false,
  poweredByHeader: false,
  // Self-hosting (deploy/app.Dockerfile) builds a standalone server bundle; local
  // development and the test suite keep the normal `next start` layout.
  output: process.env.BUILD_STANDALONE === '1' ? 'standalone' : undefined,
  // The certificate fonts are read at runtime; make sure deployments include them.
  outputFileTracingIncludes: { '/api/approvals/[id]/certificate': ['./assets/fonts/**'] },
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          ...(isDev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]),
        ],
      },
      {
        // Invitation links carry a secret token in the path: never send it to other
        // sites via Referer. ('no-referrer' would make browsers send Origin: null,
        // which Next.js rightly rejects for Server Actions.)
        source: '/invite/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
    ];
  },
};

export default nextConfig;
