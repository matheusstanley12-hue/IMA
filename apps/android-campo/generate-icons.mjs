import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const logoPath = path.join(rootDir, 'apps/web/public/logo-ima.png');

const trimmed = await sharp(logoPath).trim().toBuffer({ resolveWithObject: true });
const w = trimmed.info.width;
const h = trimmed.info.height;
console.log('LOGO_TRIMMED:', w, 'x', h);

// Crop the orange circle emblem on the left side (square of side h, clamped to w)
const cropW = Math.min(w, Math.round(h * 1.08));
const emblem = await sharp(trimmed.data)
  .extract({ left: 0, top: 0, width: cropW, height: h })
  .trim()
  .toBuffer();

const sizes = {
  'mipmap-mdpi': 48,
  'mipmap-hdpi': 72,
  'mipmap-xhdpi': 96,
  'mipmap-xxhdpi': 144,
  'mipmap-xxxhdpi': 192,
};

for (const [dir, sz] of Object.entries(sizes)) {
  const outDir = path.join(__dirname, 'res', dir);
  fs.mkdirSync(outDir, { recursive: true });
  const inner = Math.round(sz * 0.72);
  const resizedEmblem = await sharp(emblem)
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  const radius = Math.round(sz * 0.22);
  const bgSvg = Buffer.from(
    `<svg width="${sz}" height="${sz}" xmlns="http://www.w3.org/2000/svg"><rect width="${sz}" height="${sz}" rx="${radius}" fill="#041F3E"/></svg>`
  );
  await sharp(bgSvg)
    .composite([{ input: resizedEmblem, gravity: 'center' }])
    .png()
    .toFile(path.join(outDir, 'ic_launcher.png'));
}

console.log('ICONS_GENERATED_OK');
