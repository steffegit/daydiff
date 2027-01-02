#!/usr/bin/env node
// Renders the app icon PNGs from docs/assets/logo-mark.svg with no dependencies.
// The mark is a rounded tile plus right-angled paths (M/H/V/h/v/Z), so a scanline fill is exact.
// The Mac app uses build/Daydiff.icon (Icon Composer, Liquid Glass) when Xcode 26 is available;
// build/icon-mac.png is its fallback, drawn on Apple's icon grid with the usual margin.
import { deflateSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const SUBSAMPLES = 4;

function parseMark(svg) {
  const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1].split(/[\s,]+/).map(Number);
  if (!viewBox || viewBox.length !== 4) throw new Error('logo-mark.svg needs a viewBox');
  const rect = /<rect\b([^>]*)\/>/.exec(svg)?.[1] ?? '';
  const attr = (source, name) => new RegExp(`\\b${name}="([^"]+)"`).exec(source)?.[1];
  const tile = { size: Number(attr(rect, 'width')), radius: Number(attr(rect, 'rx') ?? 0), color: hex(attr(rect, 'fill') ?? '#000000') };
  const shapes = [];
  for (const match of svg.matchAll(/<path\b([^>]*)\/>/g)) {
    const d = attr(match[1], 'd');
    const fill = attr(match[1], 'fill');
    if (d && fill) shapes.push({ color: hex(fill), edges: verticalEdges(d) });
  }
  return { viewBox, tile, shapes };
}

function hex(value) {
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  if (!match) throw new Error(`Unsupported colour ${value}`);
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The vertical edges of an orthogonal path, which are all a scanline fill needs. */
function verticalEdges(d) {
  const tokens = d.match(/[MHVZmhvz]|-?\d*\.?\d+/g) ?? [];
  const edges = [];
  let x = 0; let y = 0; let startX = 0; let startY = 0; let command = 'M';
  const addVertical = (fromY, toY) => { if (fromY !== toY) edges.push({ x, y0: Math.min(fromY, toY), y1: Math.max(fromY, toY) }); };
  for (let i = 0; i < tokens.length;) {
    if (/[A-Za-z]/.test(tokens[i])) command = tokens[i++];
    if (command === 'Z' || command === 'z') { if (x !== startX && y !== startY) throw new Error('Diagonal close in logo path'); if (x === startX) addVertical(y, startY); x = startX; y = startY; continue; }
    const value = Number(tokens[i++]);
    if (command === 'M' || command === 'm') {
      const nextY = Number(tokens[i++]);
      x = command === 'M' ? value : x + value; y = command === 'M' ? nextY : y + nextY;
      startX = x; startY = y;
      command = 'implicit line-to after M';
    } else if (command === 'H') x = value;
    else if (command === 'h') x += value;
    else if (command === 'V') { addVertical(y, value); y = value; }
    else if (command === 'v') { addVertical(y, y + value); y += value; }
    else throw new Error(`Unsupported path command ${command}`);
  }
  return edges;
}

function render(mark, size, contentSize) {
  const [vx, vy, vw] = mark.viewBox;
  const scale = contentSize / vw;
  const offset = (size - contentSize) / 2;
  const toX = (value) => offset + (value - vx) * scale;
  const toY = (value) => offset + (value - vy) * scale;
  const pixels = new Float32Array(size * size * 4);
  const coverage = new Float32Array(size);

  const addSpan = (left, right) => {
    const a = Math.max(0, left); const b = Math.min(size, right);
    if (b <= a) return;
    const first = Math.floor(a); const last = Math.floor(b);
    if (first === last) { coverage[first] += (b - a) / SUBSAMPLES; return; }
    coverage[first] += (first + 1 - a) / SUBSAMPLES;
    for (let px = first + 1; px < last && px < size; px += 1) coverage[px] += 1 / SUBSAMPLES;
    if (last < size) coverage[last] += (b - last) / SUBSAMPLES;
  };
  const composite = (row, color) => {
    for (let px = 0; px < size; px += 1) {
      const alpha = Math.min(1, coverage[px]);
      if (alpha === 0) continue;
      const index = (row * size + px) * 4;
      const keep = 1 - alpha;
      pixels[index] = color[0] * alpha + pixels[index] * keep;
      pixels[index + 1] = color[1] * alpha + pixels[index + 1] * keep;
      pixels[index + 2] = color[2] * alpha + pixels[index + 2] * keep;
      pixels[index + 3] = alpha + pixels[index + 3] * keep;
    }
  };

  const tileLeft = toX(vx); const tileSize = mark.tile.size * scale; const radius = mark.tile.radius * scale;
  for (let row = 0; row < size; row += 1) {
    coverage.fill(0);
    for (let sample = 0; sample < SUBSAMPLES; sample += 1) {
      const y = row + (sample + 0.5) / SUBSAMPLES - tileLeft;
      if (y < 0 || y > tileSize) continue;
      const dy = y < radius ? radius - y : y > tileSize - radius ? y - (tileSize - radius) : 0;
      const inset = dy > 0 ? radius - Math.sqrt(Math.max(0, radius * radius - dy * dy)) : 0;
      addSpan(tileLeft + inset, tileLeft + tileSize - inset);
    }
    composite(row, mark.tile.color);
  }
  for (const shape of mark.shapes) {
    const edges = shape.edges.map((edge) => ({ x: toX(edge.x), y0: toY(edge.y0), y1: toY(edge.y1) }));
    const top = Math.max(0, Math.floor(Math.min(...edges.map((edge) => edge.y0))));
    const bottom = Math.min(size, Math.ceil(Math.max(...edges.map((edge) => edge.y1))));
    for (let row = top; row < bottom; row += 1) {
      coverage.fill(0);
      for (let sample = 0; sample < SUBSAMPLES; sample += 1) {
        const y = row + (sample + 0.5) / SUBSAMPLES;
        const crossings = edges.filter((edge) => y >= edge.y0 && y < edge.y1).map((edge) => edge.x).sort((a, b) => a - b);
        for (let i = 0; i + 1 < crossings.length; i += 2) addSpan(crossings[i], crossings[i + 1]);
      }
      composite(row, shape.color);
    }
  }
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i += 1) {
    const alpha = pixels[i * 4 + 3];
    for (let channel = 0; channel < 3; channel += 1) out[i * 4 + channel] = alpha > 0 ? Math.round(pixels[i * 4 + channel] / alpha) : 0;
    out[i * 4 + 3] = Math.round(alpha * 255);
  }
  return out;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}
function encodePng(pixels, size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    pixels.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const mark = parseMark(readFileSync(resolve('docs/assets/logo-mark.svg'), 'utf8'));
const outputs = [
  // Windows, Linux and the window icon: the tile fills the canvas.
  [resolve('build/icon.png'), 1024, 1024],
  // macOS without Xcode 26: Apple's grid puts an 824px tile on a 1024px canvas.
  [resolve('build/icon-mac.png'), 1024, 824],
  [resolve('packaging/flatpak/icon.png'), 512, 512],
];
for (const [output, size, contentSize] of outputs) {
  const png = encodePng(render(mark, size, contentSize), size);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, png);
  process.stdout.write(`Wrote ${output} (${size}x${size}, ${png.length} bytes)\n`);
}
