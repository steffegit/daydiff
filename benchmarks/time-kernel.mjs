#!/usr/bin/env node
// TypeScript/JavaScript equivalent of the native Blood kernel benchmark.
// This measures the hot time-union + allocation-cost loop, not the full Daydiff app.

const N = 1_000_000;
const intervals = new Array(N);
for (let i = 0; i < N; i += 1) {
  const start = i * 30 + ((i * 7) % 60);
  intervals[i] = { start, end: start + 60, confirmed: 3600, rateCentsPerHour: 12000 };
}

let confirmed = 0;
let union = 0;
let cost = 0;
let cursor = 0;
let end = 0;
let started = false;
for (let i = 0; i < intervals.length; i += 1) {
  const item = intervals[i];
  confirmed += item.confirmed;
  cost += Math.floor((item.confirmed * item.rateCentsPerHour + 1800) / 3600);
  if (!started) {
    cursor = item.start;
    end = item.end;
    started = true;
  } else if (item.start > end) {
    union += end - cursor;
    cursor = item.start;
    end = item.end;
  } else if (item.end > end) {
    end = item.end;
  }
}
if (started) union += end - cursor;
let overlap = confirmed - union;
if (overlap < 0) overlap = 0;
process.stdout.write(`confirmed=${confirmed} unique=${union} overlap=${overlap} cost=${cost}\n`);
