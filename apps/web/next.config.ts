import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@proflux/shared'],
  serverExternalPackages: [
    '@proflux/api',
    '@electric-sql/pglite',
    'fastify',
    '@fastify/cors',
    '@fastify/jwt',
    '@fastify/multipart',
    '@fastify/swagger',
    '@fastify/swagger-ui',
    'drizzle-orm',
    'pdfkit',
    'pg',
    'xlsx',
  ],
  images: {
    unoptimized: true,
  },
  outputFileTracingIncludes: {
    '/api/[[...route]]': ['../../node_modules/pdfkit/js/data/**/*'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-XSS-Protection', value: '0' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
        ],
      },
    ];
  },
};

export default nextConfig;
