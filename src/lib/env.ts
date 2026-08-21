import { z } from "zod";

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
};

const optionalNonEmptyString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MONGODB_URI: optionalNonEmptyString,
  MONGODB_DB_NAME: z.string().trim().min(1).default("college_list_builder"),
  COLLEGE_SCORECARD_API_KEY: optionalNonEmptyString,
  LLM_API_KEY: optionalNonEmptyString,
  LLM_API_BASE_URL: optionalUrl,
  LLM_MODEL: z.string().trim().min(1).default("llama-3.3-70b-versatile"),
  // Best-effort abuse control for client-facing generation route.
  GENERATE_LIST_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  GENERATE_LIST_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(12),
});

export type AppEnv = z.infer<typeof envSchema>;

export function getEnv(): AppEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }

  return parsed.data;
}
