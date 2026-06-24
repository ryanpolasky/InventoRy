/** @type {import('next').NextConfig} */

// `EXPORT=true` (via `npm run build:static`) emits a fully static site to `out/`
// for Cloudflare Pages — no server, no Node runtime. a separate distDir lets it
// build alongside a running `next dev`; the build script first strips the local-
// only admin routes/pages (they need a writable fs, which CF Pages lacks).
const isExport = process.env.EXPORT === "true";

const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["three"],
  // let the in-IDE browser preview proxy reach the dev hmr endpoint.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  ...(isExport ? { output: "export", distDir: ".next-export" } : {}),
  // card art is localized into public/cards at build time; collectr's cdn is the
  // only remote fallback. `unoptimized` keeps static export happy (the site uses
  // plain <img>, not next/image, so nothing is optimized at runtime anyway).
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "public.getcollectr.com" },
    ],
  },
};

export default nextConfig;
