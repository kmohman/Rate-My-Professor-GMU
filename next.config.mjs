/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config) => {
    // Keep webpack cache in memory to avoid large .next/cache/webpack/*.pack.gz writes
    config.cache = { type: "memory" };
    return config;
  },
};

export default nextConfig;
