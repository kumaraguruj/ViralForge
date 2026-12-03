import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@viralforge/core", "@viralforge/db"],
  serverExternalPackages: ["pg", "bullmq", "ioredis", "@composio/core", "@anthropic-ai/sdk", "@langchain/langgraph", "@langchain/langgraph-checkpoint-postgres", "pino"],
  typedRoutes: false,
  devIndicators: false,
};

export default config;
