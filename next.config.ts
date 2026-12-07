import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["sharp", "googleapis"],
  // /street/<id>.md serves the record as Markdown for agents (handled by app/md/street/[id]).
  async rewrites() {
    return { beforeFiles: [{ source: "/street/:id.md", destination: "/md/street/:id" }], afterFiles: [], fallback: [] };
  },
};

export default config;
