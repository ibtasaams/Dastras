import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Decision (PROGRESS.md): the app fetches mostly client-side from the Express API, so we use the
  // previous caching model rather than Cache Components for the hackathon build.
  cacheComponents: false,
  transpilePackages: ['@dastras/shared'],
  images: {
    remotePatterns: [{ protocol: 'http', hostname: 'localhost', port: '4000' }],
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
