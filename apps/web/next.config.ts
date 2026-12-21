import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@proflux/shared'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
