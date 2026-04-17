#!/usr/bin/env node
import { execSync } from "child_process";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import { existsSync } from "fs";

const dir = dirname(fileURLToPath(import.meta.url));
const root = resolve(dir, "..");
const dist = resolve(root, "dist/worker.js");

// Build if dist is missing
if (!existsSync(dist)) {
  console.log("Building plugin...");
  execSync("node esbuild.config.mjs", { cwd: root, stdio: "inherit" });
}

const manifest = resolve(root, "src/manifest.ts");
console.log("Installing Paperclip Chat plugin...");
execSync(`npx paperclipai plugin install --manifest ${manifest}`, { stdio: "inherit" });
