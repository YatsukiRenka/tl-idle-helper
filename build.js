// Builds tl-autopilot.user.js from src/: the userscript header, then every module inside one function scope.
// Usage: node build.js          writes tl-autopilot.user.js
//        node build.js --check  exits with 1 when tl-autopilot.user.js is out of date
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(import.meta.url);
const ROOT = path.dirname(FILE);
const OUTPUT = path.join(ROOT, 'tl-autopilot.user.js');
const HEADER = 'src/header.js';
// Load order. While it is being evaluated, a module may only use the modules above it.
const MODULES = [
  'src/core/policy.mjs', 'src/core/settings.mjs', 'src/core/runtime.mjs',
  'src/browser/page.mjs', 'src/browser/page-host.mjs', 'src/browser/cli-login.mjs',
  'src/browser/updates.mjs', 'src/browser/panel.mjs', 'src/browser/main.mjs',
];

const IMPORT = /^import (\{[\w, ]+\} from )?'\.{1,2}\/[\w./-]+\.mjs';$/;
const EXPORT = /^export \{[\w, ]+\};$/;

function read(root, file) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  if (text.includes('\r')) throw new Error(file + ': carriage return');
  if (!text.endsWith('\n')) throw new Error(file + ': no final newline');
  return text;
}

// The module without its import lines (and the blank line after them) and without its final export line.
function body(root, file) {
  const lines = read(root, file).slice(0, -1).split('\n');
  let start = 0;
  while (IMPORT.test(lines[start])) start++;
  if (start && lines[start++] !== '') throw new Error(file + ': the imports must be followed by one blank line');
  const end = EXPORT.test(lines[lines.length - 1]) ? lines.length - 1 : lines.length;
  const rest = lines.slice(start, end);
  const stray = rest.findIndex((line) => /^(import|export)\b/.test(line));
  if (stray >= 0) throw new Error(`${file}:${start + stray + 1}: import and export lines belong at the top and the end`);
  return rest.join('\n');
}

function bundle(root = ROOT) {
  const text = read(root, HEADER) + "\n(() => {\n  'use strict';\n" + MODULES.map((file) => body(root, file)).join('\n\n') + '\n})();\n';
  // Fails on a syntax error, such as two modules declaring the same name.
  new vm.Script(text, { filename: 'tl-autopilot.user.js' });
  return text;
}

if (import.meta.main ?? (process.argv[1] && path.resolve(process.argv[1]) === FILE)) {
  const text = bundle();
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(OUTPUT, 'utf8') !== text) {
      console.error('tl-autopilot.user.js is out of date: run node build.js');
      process.exit(1);
    }
    console.log('tl-autopilot.user.js is up to date');
  } else {
    fs.writeFileSync(OUTPUT, text);
    console.log('wrote tl-autopilot.user.js');
  }
}

export { bundle, MODULES };
