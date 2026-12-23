import type { NextConfig } from "next";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://accounts.google.com https://www.googletagmanager.com https://checkout.razorpay.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co https://accounts.google.com https://lh3.googleusercontent.com https://www.google-analytics.com https://www.googletagmanager.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://accounts.google.com https://challenges.cloudflare.com https://www.google-analytics.com https://region1.google-analytics.com https://api.razorpay.com https://fcmregistrations.googleapis.com https://firebaseinstallations.googleapis.com https://fcm.googleapis.com",
  "worker-src 'self'",
  "frame-src https://accounts.google.com https://challenges.cloudflare.com https://www.google.com https://www.youtube-nocookie.com https://api.razorpay.com https://checkout.razorpay.com",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/api/properties/\\[id\\]/media": [
      "./node_modules/heic-decode/**/*",
      "./node_modules/libheif-js/**/*",
      "./node_modules/.pnpm/heic-decode@*/node_modules/heic-decode/**/*",
      "./node_modules/.pnpm/heic-decode@*/node_modules/libheif-js",
      "./node_modules/.pnpm/libheif-js@*/node_modules/libheif-js/**/*",
    ],
  },
  // Vercel's hosted optimizer can return 402 when its quota is unavailable.
  // Property media is already resized, compressed and converted to WebP by
  // Sharp, so serve those immutable variants directly instead of introducing
  // an optimizer dependency that can make every image disappear.
  images: {
    unoptimized: true,
    remotePatterns: [{ protocol: "https", hostname: "**.supabase.co" }],
  },
  turbopack: {
    root: process.cwd(),
  },
  async headers() {
    return [{
      source: "/images/:asset(.*-mobile-v1\\.(?:avif|webp))",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    }, {
      source: "/:asset(ongole-property-logo-162-v1\\.webp|ongole-property-icon-48-v1\\.png)",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    }, {
      source: "/(.*)",
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
        { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
        { key: "Origin-Agent-Cluster", value: "?1" },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains; preload" },
      ],
    }];
  },
};

export default nextConfig;
