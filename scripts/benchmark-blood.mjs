#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const blood = process.env.DAYDIFF_BLOOD_BENCH ?? resolve(root, 'release/blood/daydiff-blood-benchmark');
const js = resolve(root, 'benchmarks/time-kernel.mjs');
if (!existsSync(blood)) {
  console.error(`Missing native Blood benchmark binary: ${blood}\nBuild it with: (cd blood-native && blood build -o ../release/blood/daydiff-blood-benchmark)`);
  process.exit(1);
}
const rounds = Number(process.env.BENCH_ROUNDS ?? 7);

function run(command, args) {
  const started = process.hrtime.bigint();
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 120_000 });
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr || result.stdout}`);
  return { ms: elapsedMs, output: result.stdout.trim() };
}
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { min: sorted[0], median: sorted[Math.floor(sorted.length / 2)], max: sorted.at(-1) };
}

// Warm both executables, then alternate rounds to reduce cache/thermal bias.
run(blood, []);
run(process.execPath, [js]);
const bloodTimes = [];
const jsTimes = [];
let bloodOutput = '';
let jsOutput = '';
for (let round = 0; round < rounds; round += 1) {
  if (round % 2 === 0) {
    const b = run(blood, []); bloodTimes.push(b.ms); bloodOutput = b.output;
    const j = run(process.execPath, [js]); jsTimes.push(j.ms); jsOutput = j.output;
  } else {
    const j = run(process.execPath, [js]); jsTimes.push(j.ms); jsOutput = j.output;
    const b = run(blood, []); bloodTimes.push(b.ms); bloodOutput = b.output;
  }
}
if (bloodOutput !== jsOutput) throw new Error(`Output mismatch:\nBlood: ${bloodOutput}\nJS:    ${jsOutput}`);
const b = stats(bloodTimes);
const j = stats(jsTimes);
const report = {
  workload: '1,000,000 sorted intervals; union + unresolved overlap + half-up allocation cost (native Blood kernel vs JavaScript/TypeScript equivalent)',
  scope: 'Hot kernel microbenchmark only; full Daydiff application rewrite is not complete.',
  rounds,
  outputsMatch: true,
  checksum: bloodOutput,
  bloodNativeMs: { min: +b.min.toFixed(2), median: +b.median.toFixed(2), max: +b.max.toFixed(2) },
  nodeJsMs: { min: +j.min.toFixed(2), median: +j.median.toFixed(2), max: +j.max.toFixed(2) },
  speedupMedian: +(j.median / b.median).toFixed(2),
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
