import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Pin the project root so a lockfile in a parent directory is not picked up.
  turbopack: { root: import.meta.dirname },
};

export default nextConfig;
