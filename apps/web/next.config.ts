import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The workspace packages live two folders up; trace their files into the deployment.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  // Old catalog routes from before the three-page web app (Agent context 7.12): one route, /listings (BMC-22).
  async redirects() {
    return ["/listing", "/market", "/buy"].map((source) => ({ source, destination: "/listings", permanent: true }));
  },
};

export default nextConfig;
