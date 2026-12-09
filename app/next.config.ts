import type { NextConfig } from "next";

// ponytail: Cache Components off. Every page is per-user live planning data, so
// there is nothing worth prerendering; turn it on if public/static pages appear.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
