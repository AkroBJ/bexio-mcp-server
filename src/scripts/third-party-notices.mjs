#!/usr/bin/env node
/**
 * Writes ../THIRD_PARTY_NOTICES.txt: the license of every production dependency.
 *
 * The .mcpb bundles all dependencies into one file (dist/index.mjs) and the UI panels
 * into single HTML files, which drops the license files that ship with each package.
 * MIT, ISC and BSD all require the notice to travel with the code, so the bundle
 * carries this file instead. Run after `npm ci`: cd src && npm run notices
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(fs.readFileSync(path.join(srcDir, "package-lock.json"), "utf8"));
const STANDARD = {
  MIT: `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`,
  ISC: `Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`,
};
const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.(md|txt|markdown))?$/i;

const entries = [];
for (const [key, meta] of Object.entries(lock.packages ?? {})) {
  if (!key || meta.dev || meta.devOptional) continue;
  const dir = path.join(srcDir, key);
  if (!fs.existsSync(dir)) continue; // optional package for another platform
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const name = pkg.name ?? key.replace(/^.*node_modules\//, "");
  const license = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? meta.license ?? "UNKNOWN";
  const files = fs.readdirSync(dir).filter((f) => LICENSE_FILE.test(f)).sort();
  const text = files.map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim()).join("\n\n");
  const author = typeof pkg.author === "string" ? pkg.author : pkg.author?.name;
  entries.push({ name, version: pkg.version, license, text, author, repo: pkg.repository?.url ?? pkg.repository });
}

const seen = new Set();
const unique = entries
  .sort((a, b) => a.name.localeCompare(b.name) || String(a.version).localeCompare(String(b.version)))
  .filter((e) => {
    const id = `${e.name}@${e.version}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

const counts = {};
for (const e of unique) counts[e.license] = (counts[e.license] ?? 0) + 1;

let out = `THIRD-PARTY SOFTWARE NOTICES

bexio-mcp-server (Akrodyn edition) includes the following third-party packages.
${unique.length} packages: ${Object.entries(counts).map(([l, n]) => `${l} ${n}`).join(", ")}.

`;
for (const e of unique) {
  out += `${"=".repeat(78)}\n${e.name}@${e.version} (${e.license})\n`;
  if (e.repo) out += `${String(e.repo).replace(/^git\+/, "")}\n`;
  out += "\n";
  out += e.text
    ? `${e.text}\n\n`
    : `No license file in the package. License: ${e.license}${e.author ? `, copyright: ${e.author}` : ""}` +
      `${STANDARD[e.license] ? " (standard text at the end of this file)" : ""}.\n\n`;
}
const missing = new Set(unique.filter((e) => !e.text && STANDARD[e.license]).map((e) => e.license));
for (const id of missing) out += `${"=".repeat(78)}\nStandard ${id} license text\n\n${STANDARD[id]}\n\n`;

const target = path.join(srcDir, "..", "THIRD_PARTY_NOTICES.txt");
fs.writeFileSync(target, out.replace(/\r\n?/g, "\n"));
console.log(`Wrote ${path.relative(process.cwd(), target)}: ${unique.length} packages (${JSON.stringify(counts)})`);
