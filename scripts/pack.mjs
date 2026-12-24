import './build-dist.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipDirectory } from './lib/zip.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, 'release', 'descomprimida');

const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.json'), 'utf8'));
const required = ['manifest.json', 'src/background/service-worker.js', 'src/content/content.js', 'src/popup/popup.html', 'icons/icon128.png'];
for (const rel of required) {
  if (!existsSync(path.join(dist, rel))) throw new Error(`Falta ${rel} en dist`);
}

const { buffer: zip, count } = await zipDirectory(dist, { prefix: 'S4Alert/' });
await mkdir(outDir, { recursive: true });
const zipPath = path.join(outDir, `S4Alert-${manifest.version}.zip`);
await writeFile(zipPath, zip);

console.log(`ZIP listo: ${zipPath} (${count} archivos en S4Alert/, ${(zip.length / 1024).toFixed(1)} KB)`);
