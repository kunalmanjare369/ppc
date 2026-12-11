import type { NextConfig } from "next";

// ponytail: Cache Components off. Every page is per-user live planning data, so
// there is nothing worth prerendering; turn it on if public/static pages appear.
const nextConfig: NextConfig = {
  // schedule screenshots / PDFs go to a server action (Vercel caps requests at 4.5 MB)
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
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
