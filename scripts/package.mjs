import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { unzipSync, zipSync } from 'fflate';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const files = Object.create(null);
for (const name of ['manifest.json', manifest.desktop.script, manifest.desktop.style, 'LICENSE']) {
  files[name] = new Uint8Array(await readFile(name));
}
assert.ok(files[manifest.desktop.script].length <= 2 * 1024 * 1024);
assert.ok(files[manifest.desktop.style].length <= 256 * 1024);

// ZIP 存储本地时间，固定相同的日历字段，避免打包机器和时区影响校验值
const zip = zipSync(files, { level: 9, mtime: new Date(2000, 0, 1) });
assert.deepEqual(unzipSync(zip), files);
const name = `codexhost-enhancements-v${manifest.version}.zip`;
const digest = createHash('sha256').update(zip).digest('hex');
await mkdir('dist', { recursive: true });
await writeFile(`dist/${name}`, zip);
await writeFile(`dist/${name}.sha256`, `${digest}  ${name}\n`);
console.log(`dist/${name}  SHA-256 ${digest}`);
