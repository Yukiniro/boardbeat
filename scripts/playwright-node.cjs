#!/usr/bin/env node
"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");

const runtimeDir = path.join(os.homedir(), ".cache", "boardbeat-playwright");

function playwrightPackageDir() {
  try {
    return path.dirname(require.resolve("playwright/package.json"));
  } catch {
    return null;
  }
}

function runtimePlaywrightDir() {
  const dir = path.join(runtimeDir, "node_modules", "playwright");
  return fs.existsSync(path.join(dir, "package.json")) ? dir : null;
}

function ensureRuntime() {
  if (playwrightPackageDir() || runtimePlaywrightDir()) return;
  fs.mkdirSync(runtimeDir, { recursive: true });
  const manifest = path.join(runtimeDir, "package.json");
  if (!fs.existsSync(manifest)) {
    fs.writeFileSync(
      manifest,
      `${JSON.stringify({ name: "boardbeat-playwright", private: true }, null, 2)}\n`,
    );
  }
  const installer = spawnSync("pnpm", ["add", "playwright"], {
    cwd: runtimeDir,
    stdio: "inherit",
  });
  if (installer.status !== 0) {
    const fallback = spawnSync("npm", ["install", "playwright"], {
      cwd: runtimeDir,
      stdio: "inherit",
    });
    if (fallback.status !== 0) {
      throw new Error("failed to install playwright for UI checks");
    }
  }
}

function nodePathWithPlaywright() {
  const dirs = [];
  const runtimeModules = path.join(runtimeDir, "node_modules");
  if (fs.existsSync(runtimeModules)) dirs.push(runtimeModules);
  if (process.env.NODE_PATH) dirs.push(process.env.NODE_PATH);
  return dirs.join(path.delimiter);
}

function run() {
  const args = process.argv.slice(2).filter((arg, index) => !(index === 0 && arg === "--"));
  const script = args[0];
  if (!script) {
    console.error("usage: node scripts/playwright-node.cjs <script> [...args]");
    process.exit(1);
  }
  ensureRuntime();
  if (!playwrightPackageDir() && !runtimePlaywrightDir()) {
    throw new Error("playwright is still unavailable after install");
  }
  const env = { ...process.env, NODE_PATH: nodePathWithPlaywright() };
  Module._initPaths();
  const result = spawnSync(process.execPath, [path.resolve(script), ...args.slice(1)], {
    stdio: "inherit",
    env,
  });
  process.exit(result.status ?? 1);
}

run();
