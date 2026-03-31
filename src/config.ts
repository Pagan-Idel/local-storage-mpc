import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const envSchema = z.object({
  baseUrl: z.string().url(),
  basePath: z
    .string()
    .default("/cloud")
    .transform((value) => normalizeBasePath(value)),
  username: z.string().min(1),
  password: z.string().min(1),
  root: z
    .string()
    .min(1)
    .default("agenctic_storage")
    .transform((value) => trimSlashes(value)),
  insecure: z.boolean().default(false),
});

const parsed = envSchema.parse({
  baseUrl: process.env.FILEBROWSER_BASE_URL,
  basePath: process.env.FILEBROWSER_BASE_PATH ?? "/cloud",
  username: process.env.FILEBROWSER_USERNAME,
  password: process.env.FILEBROWSER_PASSWORD,
  root: process.env.FILEBROWSER_ROOT ?? "agenctic_storage",
  insecure: parseBoolean(process.env.FILEBROWSER_INSECURE ?? "false"),
});

if (parsed.insecure) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
}

function normalizeBasePath(value: string): string {
  if (!value.startsWith("/")) {
    return `/${value.replace(/\/+$/, "")}`;
  }
  return value.replace(/\/$/, "");
}

function trimSlashes(value: string): string {
  return value.replace(/^\/+/, "").replace(/\/+$/, "");
}

function parseBoolean(raw: string): boolean {
  return ["1", "true", "yes"].includes(raw.toLowerCase());
}

export const appConfig = {
  ...parsed,
  baseUrl: parsed.baseUrl.replace(/\/$/, ""),
};
export type AppConfig = typeof appConfig;
