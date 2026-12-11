import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // tesseract.js ships a worker and a wasm build that must stay on disk and be
  // required at runtime; bundling it breaks the worker path.
  serverExternalPackages: ["tesseract.js"],
  partialPrefetching: true,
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
