import { cp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const manifestSrc = path.join(root, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestSrc, 'utf8'));
await writeFile(path.join(dist, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

await cp(path.join(root, 'src'), path.join(dist, 'src'), {
  recursive: true,
  filter: (source) => !source.endsWith(`${path.sep}adapters${path.sep}README.md`),
});
await cp(path.join(root, 'icons'), path.join(dist, 'icons'), { recursive: true });

for (const required of ['manifest.json', 'src/background/service-worker.js', 'src/content/content.js', 'src/popup/popup.html', 'icons/icon128.png']) {
  if (!existsSync(path.join(dist, required))) {
    throw new Error(`Falta ${required} en dist`);
  }
}

console.log(`dist listo: ${dist} (v${manifest.version})`);
