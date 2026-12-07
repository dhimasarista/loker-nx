import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @loker/core opens SQLite through node:sqlite; load it from node_modules at
  // runtime instead of bundling it.
  serverExternalPackages: ["@loker/core", "@loker/mailer", "nodemailer"],
};

export default nextConfig;
