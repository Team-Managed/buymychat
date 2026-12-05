import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The workspace packages live two folders up; trace their files into the deployment.
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
};

export default nextConfig;
