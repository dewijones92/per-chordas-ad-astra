import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const PUBLIC = join(import.meta.dirname, '..', 'apps', 'web', 'public');
const ICONS = [
  { file: 'icon-192.png', size: 192, rounded: true, scale: 1 },
  { file: 'icon-512.png', size: 512, rounded: true, scale: 1 },
  { file: 'maskable-512.png', size: 512, rounded: false, scale: 0.85 },
  { file: 'apple-180.png', size: 180, rounded: false, scale: 0.95 },
];
const SAMPLES = 4;

const svg = readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8');

function attribute(tag, name) {
  const found = new RegExp(`<${tag}[^>]*\\s${name}="([^"]+)"`).exec(svg);
  if (!found) throw new Error(`favicon.svg has no ${name} on its <${tag}>`);
  return found[1];
}

const colour = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

function corners(path) {
  const points = [];
  let at = [0, 0];
  for (const [, command, rest] of path.matchAll(/([MLl])([^MLlz]*)/g)) {
    const numbers = rest.match(/-?\d+(?:\.\d+)?/g).map(Number);
    for (let i = 0; i < numbers.length; i += 2) {
      const from = command === 'l' ? at : [0, 0];
      at = [from[0] + numbers[i], from[1] + numbers[i + 1]];
      points.push(at);
    }
  }
  return points;
}

const box = Number(attribute('rect', 'width'));
const radius = Number(attribute('rect', 'rx'));
const ground = colour(attribute('rect', 'fill'));
const star = corners(attribute('path', 'd'));
const fill = colour(attribute('path', 'fill'));
const line = colour(attribute('path', 'stroke'));
const halfLine = Number(attribute('path', 'stroke-width')) / 2;
const edges = star.map((from, i) => [from, star[(i + 1) % star.length]]);

function inStar(x, y) {
  let inside = false;
  for (const [[ax, ay], [bx, by]] of edges) {
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function toEdge(x, y) {
  let nearest = Infinity;
  for (const [[ax, ay], [bx, by]] of edges) {
    const dx = bx - ax;
    const dy = by - ay;
    const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
    const t = Math.min(1, Math.max(0, along));
    nearest = Math.min(nearest, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return nearest;
}

function onGround(x, y) {
  const dx = Math.max(radius - x, x - (box - radius), 0);
  const dy = Math.max(radius - y, y - (box - radius), 0);
  return Math.hypot(dx, dy) <= radius;
}

function colourAt(x, y, { rounded, scale }) {
  const sx = (x - box / 2) / scale + box / 2;
  const sy = (y - box / 2) / scale + box / 2;
  if (toEdge(sx, sy) <= halfLine) return line;
  if (inStar(sx, sy)) return fill;
  return rounded && !onGround(x, y) ? null : ground;
}

function pixel(px, py, icon) {
  const sum = [0, 0, 0];
  let hits = 0;
  for (let i = 0; i < SAMPLES * SAMPLES; i += 1) {
    const x = ((px + ((i % SAMPLES) + 0.5) / SAMPLES) * box) / icon.size;
    const y = ((py + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES) * box) / icon.size;
    const seen = colourAt(x, y, icon);
    if (!seen) continue;
    hits += 1;
    for (let c = 0; c < 3; c += 1) sum[c] += seen[c];
  }
  const alpha = Math.round((255 * hits) / (SAMPLES * SAMPLES));
  return [...sum.map((total) => (hits === 0 ? 0 : Math.round(total / hits))), alpha];
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(icon) {
  const { size } = icon;
  const row = 1 + size * 4;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) raw.set(pixel(x, y, icon), y * row + 1 + x * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(join(PUBLIC, 'icons'), { recursive: true });
for (const icon of ICONS) {
  const bytes = png(icon);
  writeFileSync(join(PUBLIC, 'icons', icon.file), bytes);
  console.info('dewidebug icon drawn', { file: icon.file, bytes: bytes.length });
}
