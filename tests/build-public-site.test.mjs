import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildPublicSite, findDroppedReferences, listPublicFiles } from "../scripts/build-public-site.mjs";

test("the published site keeps the pages and leaves internal files out", () => {
  const files = new Set(listPublicFiles());

  for (const expected of [
    "index.html",
    "staff-dashboard.html",
    "cms.html",
    "robots.txt",
    "sitemap.xml",
    "workspace-service-worker.js",
    "llms.txt",
    "llms-full.txt",
    ".well-known/mcp.json",
    "js/supabase-config.js",
    "admin-local/public/index.html",
    "admin-local/public/admin.js"
  ]) {
    assert.ok(files.has(expected), `${expected} should be published`);
  }
  assert.ok([...files].some(file => file.startsWith("en/")), "English pages should be published");

  const leaked = [...files].filter(file =>
    /^(?:supabase|tests|scripts|docs|resources|legacy|server-data|shared|\.github)\//.test(file) ||
    /^(?:accounts-server\.mjs|package(?:-lock)?\.json|readme\.md|running_localCMS\.md|CNAME)$/i.test(file) ||
    /^admin-local\/(?!public\/)/.test(file) ||
    /(?:^|\/)(?:node_modules|\.tmp[^/]*)\//.test(file) ||
    /before-widget-builder/.test(file) ||
    /^static\/(?:html|css) originales\//.test(file)
  );
  assert.deepEqual(leaked, []);
});

test("the check reports a page reference the published folder lost", t => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "bcc-public-test-"));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));

  const files = buildPublicSite(outDir);
  assert.equal(findDroppedReferences(outDir, files).size, 0);

  const index = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
  const stylesheet = index.match(/href="\/?(css\/[^"?#]+\.css)/)?.[1];
  assert.ok(stylesheet, "index.html should link a stylesheet under css/");
  fs.rmSync(path.join(outDir, stylesheet));

  const dropped = findDroppedReferences(outDir, files);
  assert.ok(dropped.has(stylesheet), `expected ${stylesheet} to be reported`);
  assert.ok(dropped.get(stylesheet).has("index.html"));
});
