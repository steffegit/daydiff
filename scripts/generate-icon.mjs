#!/usr/bin/env node
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

function renderIcon(size) {
  const scale = size / 1024;
  const pixels = Buffer.alloc(size * size * 4);
  const inRoundedRect = (x, y, left, top, width, height, radius) => {
    const cx = Math.max(left + radius, Math.min(x, left + width - radius));
    const cy = Math.max(top + radius, Math.min(y, top + height - radius));
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2 && x >= left && x <= left + width && y >= top && y <= top + height;
  };
  const paint = (x, y, [r, g, b, a = 255]) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const index = (y * size + x) * 4;
    const srcA = a / 255;
    const dstA = pixels[index + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA === 0) return;
    pixels[index] = Math.round((r * srcA + pixels[index] * dstA * (1 - srcA)) / outA);
    pixels[index + 1] = Math.round((g * srcA + pixels[index + 1] * dstA * (1 - srcA)) / outA);
    pixels[index + 2] = Math.round((b * srcA + pixels[index + 2] * dstA * (1 - srcA)) / outA);
    pixels[index + 3] = Math.round(outA * 255);
  };
  const fillRect = (left, top, width, height, color, radius = 0) => {
    const l = Math.round(left * scale);
    const t = Math.round(top * scale);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const r = radius * scale;
    for (let y = t; y < t + h; y += 1) {
      for (let x = l; x < l + w; x += 1) {
        if (r === 0 || inRoundedRect(x + 0.5, y + 0.5, l, t, w, h, r)) paint(x, y, color);
      }
    }
  };
  const ink = [22, 35, 43];
  const paper = [242, 244, 239];
  const teal = [14, 117, 103];
  const amber = [184, 106, 29];
  const blue = [47, 90, 120];
  const muted = [207, 219, 214];
  fillRect(0, 0, 1024, 1024, ink, 190);
  fillRect(150, 150, 724, 724, paper, 118);
  fillRect(252, 270, 520, 84, teal, 30);
  fillRect(252, 404, 360, 84, blue, 30);
  fillRect(252, 538, 460, 84, amber, 30);
  fillRect(252, 690, 120, 48, muted, 20);
  fillRect(404, 690, 220, 48, muted, 20);
  fillRect(656, 690, 116, 48, teal, 20);
  return pixels;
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
function encodePng(size) {
  const pixels = renderIcon(size);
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

for (const [output, size] of [[resolve('build/icon.png'), 1024], [resolve('packaging/flatpak/icon.png'), 512]]) {
  const png = encodePng(size);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, png);
  process.stdout.write(`Wrote ${output} (${size}x${size}, ${png.length} bytes)\n`);
}
