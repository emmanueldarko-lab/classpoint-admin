import dotenv from "dotenv";

if (process.env.NODE_ENV !== "production") {
  dotenv.config({ path: ".env" });
}

export const env = {
  appUrl: process.env.APP_URL || "http://localhost:5173",
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean),
  databaseUrl: process.env.DATABASE_URL || "",
  directUrl: process.env.DIRECT_URL || "",
  supabaseUrl: process.env.SUPABASE_URL || "",
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
  cronSecret: process.env.CRON_SECRET || "",
  resetWebhookUrl: process.env.PASSWORD_RESET_WEBHOOK_URL || "",
  resetWebhookSecret: process.env.PASSWORD_RESET_WEBHOOK_SECRET || "",
  isProduction: process.env.NODE_ENV === "production",
};

export function isHttpsApp() {
  return env.appUrl.startsWith("https://");
}
