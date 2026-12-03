import "server-only";

export const env = {
  DATABASE_URL: process.env.DATABASE_URL ?? "",
  REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
  DATA_DIR: process.env.DATA_DIR ?? "./data",
  COMPOSIO_USER_ID: process.env.COMPOSIO_USER_ID ?? "",
  ALLOWED_EMAIL: process.env.ALLOWED_EMAIL,
};
