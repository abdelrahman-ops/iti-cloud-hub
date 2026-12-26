import type { NextConfig } from 'next';

const rawApiUrl = (process.env.API_INTERNAL_URL || 'http://localhost:4000').trim().replace(/\/+$/, '');
const apiInternalUrl = /^https?:\/\//i.test(rawApiUrl) ? rawApiUrl : `https://${rawApiUrl}`;

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_BUILD_DIR || '.next',
  transpilePackages: ['@cloudhub/shared', '@cloudhub/validation'],
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiInternalUrl}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
