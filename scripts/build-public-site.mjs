// Copies only the files the website serves into public/, the folder the
// static host publishes. Everything else in the repository (Supabase
// migrations, tests, scripts, local servers, docs, scratch folders) stays out
// of the published site.
//
//   node scripts/build-public-site.mjs           build public/
//   node scripts/build-public-site.mjs --check   build into a temp folder and
//                                                fail if a page references a
//                                                repo file that was left out
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Top-level files served as-is, besides every top-level *.html page.
const ROOT_FILES = [
  "robots.txt",
  "sitemap.xml",
  "workspace-service-worker.js",
  "llms.txt",
  "llms-full.txt",
  ".well-known/mcp.json"
];

// Folders published whole (minus the exclusions below).
const PUBLIC_DIRS = ["assets", "blog", "content", "css", "en", "js", "static"];

// The editorial CMS is a static page on top of Supabase; only its runtime
// files are published, not its local Node server or backups.
const CMS_FILES = [
  "admin-local/public/index.html",
  "admin-local/public/admin.css",
  "admin-local/public/admin.js",
  "admin-local/public/cms-draft-storage.js"
];

// Unreferenced originals kept in the repo for history only.
const EXCLUDED_PATHS = new Set(["static/html originales", "static/css originales"]);

const SKIPPED_NAMES = new Set(["node_modules", ".DS_Store", "Thumbs.db"]);

const toPosix = value => value.split(path.sep).join("/");

function walk(relativeDir) {
  const absolute = path.join(repoRoot, relativeDir);
  if (!fs.existsSync(absolute)) return [];
  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap(entry => {
    const relative = toPosix(path.join(relativeDir, entry.name));
    if (entry.name.startsWith(".") || SKIPPED_NAMES.has(entry.name) || EXCLUDED_PATHS.has(relative)) return [];
    return entry.isDirectory() ? walk(relative) : [relative];
  });
}

export function listPublicFiles() {
  const rootPages = fs.readdirSync(repoRoot, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith(".html"))
    .map(entry => entry.name);
  const files = [
    ...rootPages,
    ...ROOT_FILES.filter(file => fs.existsSync(path.join(repoRoot, file))),
    ...PUBLIC_DIRS.flatMap(walk),
    ...CMS_FILES.filter(file => fs.existsSync(path.join(repoRoot, file)))
  ];
  return [...new Set(files)].sort();
}

export function buildPublicSite(outDir = path.join(repoRoot, "public")) {
  fs.rmSync(outDir, { recursive: true, force: true });
  const files = listPublicFiles();
  for (const file of files) {
    const target = path.join(outDir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, file), target);
  }
  return files;
}

const ASSET_EXTENSIONS = "json|html?|md|m?js|css|png|jpe?g|svg|webp|gif|ico|mp4|webm|woff2?|ttf|txt|xml|webmanifest|pdf|zip";
const HTML_ATTRIBUTE = /\b(?:src|href|content|poster|data-src)\s*=\s*["']([^"']+)["']/gi;
const CSS_URL = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
const SCRIPT_PATH = new RegExp(`["'\`](\\/[A-Za-z0-9_\\-./%]+\\.(?:${ASSET_EXTENSIONS}))(?:[?#][^"'\`]*)?["'\`]`, "gi");

function referencesIn(file, source) {
  const found = [];
  const collect = (pattern, group = 1) => {
    for (const match of source.matchAll(pattern)) found.push(match[group]);
  };
  if (/\.html?$/i.test(file)) {
    collect(HTML_ATTRIBUTE);
    collect(CSS_URL);
    collect(SCRIPT_PATH);
  } else if (/\.css$/i.test(file)) {
    collect(CSS_URL);
  } else if (/\.m?js$/i.test(file)) {
    collect(SCRIPT_PATH);
  }
  return found;
}

// Maps a reference found in a published file to the repo-relative path it
// would load, or null for external links, anchors and dynamic values.
function resolveReference(fromFile, reference) {
  const value = reference.trim();
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\$\{|\{\{)/i.test(value)) return null;
  const clean = value.split(/[?#]/)[0];
  if (!clean) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    decoded = clean;
  }
  const joined = decoded.startsWith("/")
    ? path.posix.normalize(decoded.slice(1))
    : path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), decoded));
  if (joined.startsWith("..")) return null;
  return joined === "." ? "" : joined.replace(/\/$/, "");
}

function existsAsServed(baseDir, relative) {
  const absolute = path.join(baseDir, relative);
  if (!fs.existsSync(absolute)) return false;
  return fs.statSync(absolute).isFile() || fs.existsSync(path.join(absolute, "index.html"));
}

// A reference is a regression when the repo serves it today (it exists at
// the repo root) but the published folder does not. References that are
// already broken today are not this script's concern.
export function findDroppedReferences(outDir, files) {
  const dropped = new Map();
  for (const file of files) {
    const published = path.join(outDir, file);
    if (!/\.(?:html?|css|m?js)$/i.test(file) || !fs.existsSync(published)) continue;
    const source = fs.readFileSync(published, "utf8");
    for (const reference of referencesIn(file, source)) {
      const target = resolveReference(file, reference);
      if (target === null || target === "") continue;
      if (existsAsServed(repoRoot, target) && !existsAsServed(outDir, target)) {
        if (!dropped.has(target)) dropped.set(target, new Set());
        dropped.get(target).add(file);
      }
    }
  }
  return dropped;
}

function main() {
  const check = process.argv.includes("--check");
  const outDir = check ? fs.mkdtempSync(path.join(os.tmpdir(), "bcc-public-")) : path.join(repoRoot, "public");
  try {
    const files = buildPublicSite(outDir);
    const dropped = findDroppedReferences(outDir, files);
    if (dropped.size) {
      console.error("Published pages reference repo files that build-public-site.mjs leaves out:");
      for (const [target, sources] of dropped) {
        console.error(`  /${target}  (from ${[...sources].slice(0, 3).join(", ")}${sources.size > 3 ? ", ..." : ""})`);
      }
      process.exitCode = 1;
      return;
    }
    console.log(`${check ? "Checked" : "Built"} ${files.length} public files${check ? "" : ` into ${toPosix(path.relative(repoRoot, outDir))}/`}.`);
  } finally {
    if (check) fs.rmSync(outDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
