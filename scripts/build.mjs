import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
for (const field of ['version', 'author', 'repository']) {
  assert.equal(manifest[field], pkg[field], `manifest.json 与 package.json 的 ${field} 不一致`);
}
assert.equal(manifest.id, 'desktop-enhancements', '请保留已发布的插件 ID');
assert.equal(manifest.manifestVersion, 2);
assert.equal(manifest.desktop.apiVersion, 1);
assert.equal(manifest.desktop.script, 'desktop.js');
assert.equal(manifest.desktop.style, 'desktop.css');
for (const locale of ['zh-CN', 'en']) {
  for (const key of ['name', 'description', 'details']) assert.ok(manifest[key][locale].trim());
}

const result = await build({
  entryPoints: ['src/index.js'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2023',
  charset: 'utf8',
  write: false,
  banner: { js: '// Generated from src/index.js by npm run build. MIT © 2026 JaxsonWang' },
});
const script = result.outputFiles[0].text;
if (process.argv.includes('--check')) {
  if (script !== await readFile(manifest.desktop.script, 'utf8')) {
    throw new Error('desktop.js 与源码不一致，请先运行 npm run build');
  }
} else {
  await writeFile(manifest.desktop.script, script);
}
