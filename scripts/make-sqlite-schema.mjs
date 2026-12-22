import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcPath = path.join(root, "prisma", "schema.prisma");
const outPath = path.join(root, "prisma", "schema.sqlite.prisma");

const src = await readFile(srcPath, "utf8");
const out = src
  .replace(/provider\s*=\s*"postgresql"/, 'provider = "sqlite"')
  .replace(/^[ \t]*directUrl[ \t]*=[^\r\n]*\r?\n/m, "");

if (out === src || !out.includes('provider = "sqlite"') || /directUrl/.test(out)) {
  throw new Error("Failed to generate SQLite schema: datasource lines not found");
}

await writeFile(outPath, out, "utf8");
console.log(`Generated ${path.relative(root, outPath)}`);
