// Contact sheet: before/after pictures side by side in one PNG, each pair labelled with its file name.
//   node devtools/contact-sheet.mjs <before-dir> <after-dir> <out.png> [--pages a,b,…]
// Pairs match by file name (.png, top folder). A picture with no partner is drawn as a grey-red "missing" cell. --pages
// keeps the pairs whose name (without .png) contains any of the listed pieces, e.g. --pages orbit-desk-_item,midnight-phone.
// Pictures are scaled down to fit a 400x280 cell, two pairs a row; the sheet is re-scaled until it is under 8 MB
// (measured: 59 pairs ≈ 1.1 MB). Plain Node plus Python Pillow (contact-sheet.py), like imgdiff.py: no dependency. PYTHON= picks
// the interpreter. Writes nothing but <out.png> (the job file goes to the temp folder and is removed).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const pi = args.indexOf('--pages');
const pages = pi < 0 ? null : (args[pi + 1] || '').split(',').map((s) => s.trim()).filter(Boolean);
if (pi >= 0) args.splice(pi, 2);
const [before, after, out] = args;
if (!before || !after || !out || (pi >= 0 && !pages.length)) {
  console.log('Usage: node devtools/contact-sheet.mjs <before-dir> <after-dir> <out.png> [--pages a,b,…]');
  process.exit(2);
}
for (const d of [before, after]) if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) { console.log(`Not a folder: ${d}`); process.exit(2); }
const pngs = (d) => new Set(fs.readdirSync(d).filter((f) => f.endsWith('.png')));
const a = pngs(before), b = pngs(after);
let names = [...new Set([...a, ...b])].sort();
if (pages) names = names.filter((n) => pages.some((p) => n.replace(/\.png$/, '').includes(p)));
if (!names.length) { console.log('No pictures to put on the sheet.'); process.exit(1); }
const pairs = names.map((n) => ({
  label: n.replace(/\.png$/, ''),
  before: a.has(n) ? path.resolve(before, n) : null,
  after: b.has(n) ? path.resolve(after, n) : null,
}));
const missing = pairs.filter((p) => !p.before || !p.after).length;
const job = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'contact-')), 'job.json');
fs.writeFileSync(job, JSON.stringify({ pairs, cell: [400, 280], cols: 2, maxBytes: 8 * 1024 * 1024 }));
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
try {
  const py = path.join(path.dirname(fileURLToPath(import.meta.url)), 'contact-sheet.py');
  console.log(execFileSync(process.env.PYTHON || 'python3', [py, job, path.resolve(out)]).toString().trim() + (missing ? ` (${missing} with a missing side)` : ''));
} finally {
  fs.rmSync(path.dirname(job), { recursive: true, force: true });
}
