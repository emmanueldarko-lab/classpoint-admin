import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// APP_TARGET selects which workspace is built:
//   "student" -> only index.html (student app) at dist/index.html
//   "admin"   -> only admin.html (admin app), renamed to dist/index.html so it
//                can be served from the root of its own Vercel deployment
//   unset     -> both pages (local multi-page build)
const target = process.env.APP_TARGET;

function adminEntryAsIndex(): Plugin {
  return {
    name: "classpoint-admin-entry-as-index",
    apply: "build",
    closeBundle() {
      const outDir = path.resolve("dist");
      const adminFile = path.join(outDir, "admin.html");
      const indexFile = path.join(outDir, "index.html");
      if (fs.existsSync(adminFile)) {
        fs.renameSync(adminFile, indexFile);
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), ...(target === "admin" ? [adminEntryAsIndex()] : [])],
  server: {
    port: 5173,
    // Allow the two workspaces to use separate hostnames so their session
    // cookies stay independent in the same browser:
    //   student.localhost:5173  and  admin.localhost:5174
    allowedHosts: [".localhost"],
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input:
        target === "student"
          ? { student: "index.html" }
          : target === "admin"
            ? { admin: "admin.html" }
            : { student: "index.html", admin: "admin.html" },
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          query: ["@tanstack/react-query"],
          icons: ["lucide-react"],
        },
      },
    },
  },
});
