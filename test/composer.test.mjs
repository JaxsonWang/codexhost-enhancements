import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptSlider } from '../src/composer/presets.js';
import { adaptTitle } from '../src/composer/titles.js';
import { resolveComposerAdapters } from '../src/composer/bindings.js';

test('动态预设只补本地自定义目录缺失的结果，保留会话覆盖、原版配置限制与卸载行为', () => {
  const member = Symbol('resolveMember');
  const createFamily = (scope, resolve) => ({ scope, read: resolve, resolve, [member]: resolve });
  const family = createFamily({}, () => null);
  const saved = { ...family };
  const status = { applied: 0 };
  const restore = adaptSlider({ family, createFamily, native: 'native', presets: 'presets',
    config: 'config', provider: 'provider', defaultProvider: 'factory-default', reserved: 'reserved',
    excluded: config => Boolean(config.model_catalog_json) }, status);
  const params = { hostId: 'local', conversationId: 'thread', cwd: '/project' };
  const catalog = { presets: [[{ model: 'from-server', reasoning_effort: 'variable' }]] };
  const values = { native: null, config: { data: { model_provider: 'user-defined' } }, presets: catalog };
  const get = (key, arg) => {
    if (key === 'config') assert.deepEqual(arg, { hostId: 'local', cwd: '/project' });
    if (key === 'provider') assert.equal(arg, params.conversationId);
    return values[key];
  };
  const graph = { derived$(initial, compute) {
    assert.equal(initial, null);
    return { read: compute };
  } };
  const derived = family[member](graph, params, { get });
  assert.equal(status.applied, 0, '注册派生值时不提前求值');
  const read = () => derived.read();
  assert.equal(read(), catalog);
  values.provider = 'factory-default';
  assert.equal(read(), null);
  values.provider = 'other';
  values.config.data.model_catalog_json = 'private.json';
  assert.equal(read(), null);
  delete values.config.data.model_catalog_json;
  values.reserved = true;
  assert.equal(read(), null);
  values.reserved = false;
  values.presets = null;
  assert.equal(read(), null);
  values.presets = catalog;
  params.hostId = 'remote';
  assert.equal(read(), null);
  values.native = { future: true };
  assert.equal(read(), values.native);
  assert.equal(status.applied, 1);
  restore();
  assert.deepEqual(family, saved);
});

test('标题预览沿用已有生成服务，隔离账号切换，失败回退且不改请求路由', async () => {
  const original = { generateTitle(request) { assert.equal(this, original); return request; } };
  const services = { threadMetadataGeneration: original };
  const format = (input, text) => (text ? 'untrusted ' + text + '\n' : '') + 'Task\n' + input;
  const input = 'https://example.com/';
  const request = { prompt: format(input), modelProvider: 'custom-X', cwd: '/abc', hostId: 'local',
    readOnlyAppToolAllowlist: ['kept'] };
  const status = { applied: 0, fallback: 0 };
  let current = true;
  let reads = 0;
  let failure = false;
  const undo = adaptTitle(services, { defaultProvider: 'native', scope: () => ({}), account: () => () => current,
    format, preview(scope, text, host) {
      assert.equal(host, 'local');
      if (text !== input) return;
      return async () => {
        reads++;
        if (failure) throw new Error('timeout');
        return 'page excerpt';
      };
    } }, status);
  const generate = value => services.threadMetadataGeneration.generateTitle(value);
  for (const override of [{ prompt: () => 'existing' }, { prompt: input }, { modelProvider: 'native' },
    { hostId: 'remote' }, { serviceName: 'special' }, { prompt: format(input + ' ' + input) }]) {
    const untouched = { ...request, ...override };
    assert.equal(generate(untouched), untouched);
  }
  const enriched = generate(request);
  assert.equal(reads, 0);
  assert.deepEqual({ ...enriched, prompt: await enriched.prompt() }, { ...request, prompt: format(input, 'page excerpt') });
  failure = true;
  assert.equal(await generate(request).prompt(), request.prompt);
  failure = false;
  const pending = generate(request);
  current = false;
  assert.equal(await pending.prompt(), '');
  assert.deepEqual(status, { applied: 1, fallback: 1 });
  current = true;
  const beforeDisable = generate(request);
  undo();
  assert.equal(await beforeDisable.prompt(), request.prompt);
  assert.equal(services.threadMetadataGeneration, original);
});

test('模块不唯一时保留原版实现，不执行候选工厂', () => {
  const factory = () => { throw new Error('.presets.some reasoning_effort .model_provider'); };
  const adapters = resolveComposerAdapters({ c: { a: {}, b: {} }, m: { a: factory, b: factory } });
  assert.throws(adapters.slider, /无法唯一识别/);
  assert.throws(adapters.title, /无法唯一识别/);
});
