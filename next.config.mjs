/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config, { dev }) => {
    if (dev) {
      // Keep webpack dev cache in memory so .next/cache/webpack/*.pack.gz doesn't exhaust tight disk space
      config.cache = { type: "memory" };
    }
    return config;
  },
};

export default nextConfig;
