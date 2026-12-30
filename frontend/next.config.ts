import type { NextConfig } from 'next';

// File names in public/fonts hold a content hash (src/app/fonts.css).
const FONT_CACHE = {
  source: '/fonts/:file*',
  headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
};

const nextConfig: NextConfig = {
  async headers() {
    return [FONT_CACHE];
  },
  reactStrictMode: true,
  output: 'standalone',
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'www.piaotia.com' }],
  },
  experimental: {
    // Without Vercel (docker compose, next start) a proxied request ends after 30 s; a chapter takes longer to translate.
    proxyTimeout: 120_000,
    optimizePackageImports: ['lucide-react', 'framer-motion'],
  },
  async rewrites() {
    // Use backend Docker service name for production
    const backendUrl = process.env.BACKEND_URL || 'http://backend:8080';
    return [
      {
        source: '/api/:path*',
        destination: `${backendUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
