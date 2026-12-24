#!/usr/bin/env node
/**
 * Command line tool similar to PROJ `cct +proj=tinshift +file=...`.
 *
 * Usage: tinshift [-I] [-d decimals] file.json [input.txt]
 *
 * Reads whitespace separated "x y [z [t]]" lines from the input file or
 * stdin, writes transformed coordinates. Lines starting with # are skipped.
 * Failed points are reported as "# Record n TRANSFORMATION ERROR: <line>",
 * like cct.
 */
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createReadStream } from 'node:fs';
import { TinShift } from '../src/index.js';

const args = process.argv.slice(2);
let inverse = false;
let decimals = 4;
const files = [];
for (let i = 0; i < args.length; ++i) {
  const a = args[i];
  if (a === '-I') inverse = true;
  else if (a === '-d') decimals = Number(args[++i]);
  else if (a === '-h' || a === '--help') {
    console.log('Usage: tinshift [-I] [-d decimals] file.json [input.txt]');
    process.exit(0);
  } else files.push(a);
}
if (files.length < 1) {
  console.error('Usage: tinshift [-I] [-d decimals] file.json [input.txt]');
  process.exit(1);
}

let t;
try {
  t = TinShift.fromJSON(readFileSync(files[0], 'utf8'));
} catch (e) {
  console.error(`tinshift: invalid model: ${e.message}`);
  process.exit(1);
}

const rl = createInterface({ input: files[1] ? createReadStream(files[1]) : process.stdin });
let record = 0;
for await (const line of rl) {
  const trimmed = line.trim();
  if (trimmed === '' || trimmed.startsWith('#')) continue;
  const v = trimmed.split(/\s+/).map(Number);
  const c = [v[0], v[1], v[2] ?? 0];
  const r = inverse ? t.inverse(c) : t.forward(c);
  if (r === null) {
    console.log(`# Record ${record} TRANSFORMATION ERROR: ${trimmed}`);
  } else {
    console.log(r.map((n) => n.toFixed(decimals)).join(' '));
  }
  record++;
}
