import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL(".vite/manifest.json", dist), "utf8"));
const budget = 155 * 1024;
const initialFiles = new Set();

function collect(key) {
  const chunk = manifest[key];
  if (initialFiles.has(chunk.file)) return;
  initialFiles.add(chunk.file);
  for (const dependency of chunk.imports ?? []) collect(dependency);
}

collect("index.html");
const size = [...initialFiles].reduce((total, file) => total + gzipSync(readFileSync(new URL(file, dist))).length, 0);
console.log(`Initial JavaScript: ${(size / 1024).toFixed(1)} KiB gzip (budget ${budget / 1024} KiB)`);
if (size > budget) process.exitCode = 1;
