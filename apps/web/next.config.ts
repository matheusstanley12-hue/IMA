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
};

export default nextConfig;
