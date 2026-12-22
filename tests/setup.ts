import { execSync } from "node:child_process";

const dbUrl = "file:./test.db";
process.env.DATABASE_URL = dbUrl;
process.env.NODE_ENV = "test";
process.env.APP_URL = "http://localhost:5173";
process.env.CRON_SECRET = "test-cron-secret-1234567890";

execSync(
  'npx prisma db push --schema prisma/schema.sqlite.prisma --skip-generate --force-reset',
  { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" },
);
