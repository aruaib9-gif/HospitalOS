const isProd = process.env.NODE_ENV === "production";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // `next build` emits .next/standalone: a self-contained server for Docker / any Node host.
  // Vercel builds its own server output, so standalone is only for other hosts.
  ...(process.env.VERCEL ? {} : { output: "standalone" }),
  // The MongoDB driver, bcrypt and nodemailer stay as Node dependencies of the server bundle.
  serverExternalPackages: ["mongodb", "bcryptjs", "nodemailer"],
  // Landing-page photography (Unsplash licence), resized and cached by next/image.
  images: {
    remotePatterns: [{ protocol: "https", hostname: "images.unsplash.com", pathname: "/**" }],
  },
  async headers() {
    const security = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
    ];
    if (isProd) {
      security.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
    }
    return [{ source: "/:path*", headers: security }];
  },
};

export default nextConfig;
