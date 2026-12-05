import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The workspace packages live two folders up; trace their files into the deployment.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  // Routes dropped for the three-page web app (Agent context 7.12) send old links to where that content lives now.
  async redirects() {
    return [
      ...["/listing", "/market", "/buy"].map((source) => ({ source, destination: "/listings", permanent: true })),
      ...["/start", "/sell/new"].map((source) => ({ source, destination: "/sell", permanent: true })),
      { source: "/p/:project", destination: "/listings?project=:project", permanent: true },
      { source: "/a/:name", destination: "/listings?seller=:name", permanent: true },
      { source: "/wallet", destination: "/", permanent: true },
    ];
  },
};

export default nextConfig;
