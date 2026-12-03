import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function insideShield(nx, ny) {
  // nx, ny in [-1, 1], 顶部略尖、底部盾形收口
  const ax = Math.abs(nx);
  if (ny < -0.78 || ny > 0.86) return false;
  if (ny < -0.45) {
    // 顶边微斜
    const topY = -0.78 + 0.24 * (ax / 0.72);
    return ny >= topY && ax <= 0.72;
  }
  if (ny <= 0.05) {
    return ax <= 0.72;
  }
  // 下半部平滑收口到 (0, 0.86)
  const t = (ny - 0.05) / (0.86 - 0.05);
  const maxX = 0.72 * Math.sqrt(Math.max(0, 1 - t * t));
  return ax <= maxX;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4;
  const strokeHalf = 0.115;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = (x + (sx + 0.5) / samples) / size;
          const py = (y + (sy + 0.5) / samples) / size;
          const nx = px * 2 - 1;
          const ny = py * 2 - 1;

          // 圆角渐变底色
          const rr = 0.22;
          const qx = Math.max(0, Math.abs(px - 0.5) - (0.5 - rr));
          const qy = Math.max(0, Math.abs(py - 0.5) - (0.5 - rr));
          const inBg = Math.hypot(qx, qy) <= rr;

          if (!inBg) continue;

          // 翠绿渐变背景 (#10b981 -> #047857)
          const gMix = (px + py) * 0.5;
          let r = 16 * (1 - gMix) + 4 * gMix;
          let g = 185 * (1 - gMix) + 120 * gMix;
          let b = 129 * (1 - gMix) + 87 * gMix;

          if (insideShield(nx, ny)) {
            // 盾牌内部柔和亮白半透明叠层
            const sMix = 0.22;
            r = r * (1 - sMix) + 255 * sMix;
            g = g * (1 - sMix) + 255 * sMix;
            b = b * (1 - sMix) + 255 * sMix;
          }

          // 白色对勾（两段折线）
          const d1 = distToSegment(nx, ny, -0.34, 0.02, -0.08, 0.28);
          const d2 = distToSegment(nx, ny, -0.08, 0.28, 0.38, -0.24);
          if (Math.min(d1, d2) <= strokeHalf) {
            r = 255;
            g = 255;
            b = 255;
          }

          rAcc += r;
          gAcc += g;
          bAcc += b;
          aAcc += 255;
        }
      }

      const denom = samples * samples;
      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(rAcc / denom);
      rgba[idx + 1] = Math.round(gAcc / denom);
      rgba[idx + 2] = Math.round(bAcc / denom);
      rgba[idx + 3] = Math.round(aAcc / denom);
    }
  }

  return encodePng(size, size, rgba);
}

const outDir = join(process.cwd(), 'public', 'icon');
mkdirSync(outDir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const png = renderIcon(size);
  writeFileSync(join(outDir, `${size}.png`), png);
}

console.log('Generated icons in', outDir);
