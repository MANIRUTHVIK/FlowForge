import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@flowforge/contracts', '@flowforge/shared'],
};

export default nextConfig;
