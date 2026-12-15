// Run once on the operator workstation; never download at deployment time.
// Optional argument: a directory with the five manually downloaded JPEGs, named by the asset stem.
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from '@playwright/test';

const root = resolve('apps/web/public/media/categories');
const sources = {
  'office-plants': 'https://images.unsplash.com/photo-1763306934305-39de4bbf19d9?auto=format&fit=crop&fm=jpg&ixid=NHwxMjA3fDA%3D&ixlib=rb-4.1.0&q=85&w=2400',
  'hanging-plants': 'https://images.unsplash.com/photo-1772795810264-2b46ab4622ea?auto=format&fit=crop&fm=jpg&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D&ixlib=rb-4.1.0&q=85&w=2400',
  'jasmine-climbers': 'https://images.unsplash.com/photo-1779104852713-aebf2e418910?auto=format&fit=crop&fm=jpg&ixid=NHwxMjA3fDA%3D&ixlib=rb-4.1.0&q=85&w=2400',
  'trees': 'https://images.unsplash.com/photo-1757681745764-135e27f90ea5?auto=format&fit=crop&fm=jpg&ixid=NHwxMjA3fDA%3D&ixlib=rb-4.1.0&q=85&w=2400',
  'fruits-herbs': 'https://images.unsplash.com/photo-1551808412-621ce53e64e4?auto=format&fit=crop&fm=jpg&ixid=NHwxMjA3fDA%3D&ixlib=rb-4.1.0&q=85&w=2400',
};
const rareSource = process.argv.find(arg => arg.startsWith('--rare-source='))?.slice('--rare-source='.length);
const inputDir = rareSource ? undefined : process.argv[2];
const files = new Map();
const temp = await mkdtemp(join(tmpdir(), 'qleaves-categories-'));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  async function prepare(stem, bytes, sizes) {
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error(`Unexpected image size: ${stem}`);
    const result = await page.evaluate(async ({ data, sizes }) => {
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      try {
        const edge = Math.min(bitmap.width, bitmap.height);
        if (edge < Math.max(...sizes)) throw new Error('Source image is too small for the requested square crop');
        const out = [];
        for (const size of sizes) {
          const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, (bitmap.width-edge)/2, (bitmap.height-edge)/2, edge, edge, 0, 0, size, size);
          const encoded = canvas.toDataURL('image/webp', 0.82);
          if (!encoded.startsWith('data:image/webp;base64,')) throw new Error('WebP encoding unavailable');
          out.push({ size, data: encoded.split(',')[1] });
        }
        return out;
      } finally { bitmap.close(); }
    }, { data: bytes.toString('base64'), sizes });
    for (const {size, data} of result) {
      const name = `${stem}-${size}.webp`, content = Buffer.from(data, 'base64');
      if (content.toString('ascii', 0, 4) !== 'RIFF' || content.toString('ascii', 8, 12) !== 'WEBP') throw new Error(`Invalid WebP: ${name}`);
      await writeFile(join(temp, name), content); files.set(name, content.length);
    }
  }
  for (const [stem, url] of Object.entries(rareSource ? { 'rare-exotic-plants': '' } : sources)) {
    let bytes;
    if (rareSource) bytes = await readFile(resolve(rareSource));
    else if (inputDir) bytes = await readFile(join(resolve(inputDir), `${stem}.jpg`));
    else {
      const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new Error(`Could not download ${stem}: HTTP ${response.status}. Download from the credited photo page and use the local-directory option.`);
      bytes = Buffer.from(await response.arrayBuffer());
    }
    await prepare(stem, bytes, [480, 640, 960]);
  }
  await mkdir(root, { recursive: true });
  // No existing 640/960 assets are overwritten. All inputs must decode successfully before publication.
  for (const [name, bytes] of files) {
    // copy via writeFile instead of cross-device rename (TEMP may be on a different drive).
    await writeFile(join(root, name), await readFile(join(temp, name)), rareSource ? { flag: 'wx' } : undefined);
    console.log(`${name}: ${bytes} bytes`);
  }
  console.log(`Prepared ${files.size} files. Review the nine square crops before committing.`);
} finally {
  await browser?.close();
  await rm(temp, { recursive: true, force: true });
}
