import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const DEPLOY_EXCLUDED_DIRS = new Set([".git", ".vercel", ".workbuddy-ai", "node_modules", "dist", "coverage", ".vite", "supabase", "tests", "scripts"]);
const DEPLOY_EXCLUDED_FILES = new Set(["README.md", "tsconfig.app.json", "vitest.config.ts", "prisma/dev.db", "prisma/dev.db-journal", "prisma/test.db", "prisma/test.db-journal", "prisma/schema.sqlite.prisma"]);

function isDeployExcluded(rel) {
  const parts = rel.split(/[\\/]/);
  if (parts.some((p) => DEPLOY_EXCLUDED_DIRS.has(p))) return true;
  if (DEPLOY_EXCLUDED_FILES.has(parts.join("/"))) return true;
  if (parts[0]?.startsWith(".env") && parts[0] !== ".env.example") return true;
  if (parts[0]?.endsWith(".log")) return true;
  return false;
}

async function walk(dir, result) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    const rel = path.relative(root, absolute).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      await walk(absolute, result);
    } else if (entry.isFile()) {
      try {
        const s = await stat(absolute);
        result.push({ rel, size: s.size });
      } catch {
        // Ignore files that disappear during the scan.
      }
    }
  }
}

const files = [];
await walk(root, files);

const total = files.reduce((sum, f) => sum + f.size, 0);
const nodeModules = files.filter((f) => f.rel.startsWith("node_modules/")).reduce((sum, f) => sum + f.size, 0);
const dist = files.filter((f) => f.rel.startsWith("dist/")).reduce((sum, f) => sum + f.size, 0);
const deploy = files.filter((f) => !isDeployExcluded(f.rel)).reduce((sum, f) => sum + f.size, 0);
const source = files.filter((f) => !f.rel.startsWith("node_modules/") && !f.rel.startsWith("dist/") && !f.rel.startsWith(".git/")).reduce((sum, f) => sum + f.size, 0);

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;
const largest = [...files].sort((a, b) => b.size - a.size).slice(0, 12);

console.log("CLASSPOINT project-size report");
console.log("------------------------------");
console.log(`Total directory size:       ${mb(total)} (${total.toLocaleString()} bytes)`);
console.log(`Source/repo size:           ${mb(source)} (excludes node_modules, dist, .git)`);
console.log(`Frontend dependency size:   ${mb(nodeModules)} (node_modules, all dependencies)`);
console.log(`Production build size:      ${mb(dist)} (dist/)`);
console.log(`Estimated deploy upload:    ${mb(deploy)} (per .vercelignore)`);
console.log(`500 MB ceiling:             ${total < 500 * 1024 * 1024 ? "PASS" : "FAIL"}`);
console.log(`490 MB target:              ${total < 490 * 1024 * 1024 ? "PASS" : "FAIL"}`);
console.log("");
console.log("Largest individual files:");
for (const file of largest) console.log(`  ${mb(file.size).padStart(11)}  ${file.rel}`);
console.log("");
console.log("Files that must not be committed (present in working tree):");
const gitIgnored = files.filter((f) => f.rel.startsWith("node_modules/") || f.rel.startsWith("dist/") || (f.rel.startsWith(".env.") && f.rel !== ".env.example") || f.rel.endsWith(".db") || f.rel.endsWith(".log"));
for (const file of gitIgnored.slice(0, 20)) console.log(`  ${file.rel}`);
if (gitIgnored.length > 20) console.log(`  … and ${gitIgnored.length - 20} more`);
