import test from 'node:test';
import assert from 'node:assert/strict';

async function fixture(t, options = {}) {
  const calls = [];
  const target = { hostId: 'local', threadId: 'thread', latestTurnId: 'turn', generationTrigger: 'live' };
  const provider = options.provider ?? 'custom';
  const original = {
    requestUserMessagePrediction: async () => ({ text: '来自原版' }),
    readCachedUserMessagePrediction: () => 'cached',
    requestNewThreadPrediction: () => 'native',
  };
  const handlers = {};
  const manager = {
    dup() { return this; },
    onRpcBroken(callback) { handlers.broken = callback; },
    async subscribe({ type, listener }) {
      if (type === 'notification') handlers.notify = listener;
      else handlers.completed = listener;
    },
    async getCachedConversationMetadata() {
      return { modelProvider: options.provider ?? provider, latestTurnId: options.latest ?? 'turn', historyAttached: true, cwd: '/project' };
    },
    async getThreadExecutionState() { return { inProgress: false }; },
    async getConversation() {
      return { latestCollaborationMode: { mode: options.mode, settings: { model: 'selected' } } };
    },
    async sendRequest(method, params) {
      assert.equal(method, 'config/read');
      assert.equal(params.cwd, '/project');
      return { config: { model_provider: options.directoryProvider ?? provider } };
    },
    async getLatestTurnMessages() {
      options.beforeReadTurn?.();
      return { turnId: 'turn', status: options.status ?? 'completed',
        input: [{ type: 'text', text: '检查代码' }, { type: 'image', url: 'exclude' }], response: '已检查' };
    },
  };
  if (options.legacy) {
    const jobs = new Map();
    const key = 'legacy';
    original.requestUserMessagePrediction = function () { return jobs.has(key); };
  }
  const services = {
    cumberbatch: original,
    appServerManagers: { open: async () => ({ status: 'ready', manager }) },
    appServerLifecycle: { async subscribeConnectionState(callback) { callback('local', { state: 'connected' }); } },
    settings: {
      async read(key) {
        assert.equal(key, 'composer-predictions-enabled');
        return options.readSetting ? options.readSetting() : { effective: options.enabled ?? true };
      },
      async subscribe(key, callback) { handlers.setting = callback; },
    },
    textGeneration: {
      async generate(params) {
        calls.push(params);
        return {
          dup() { return this; },
          wait: async () => options.output ? options.output() : '{"suggestion":"补上回归测试"}',
          [Symbol.dispose]() { handlers.released = true; },
        };
      },
    },
  };
  const client = {
    defaults: { getRequestSignal() {}, getAdditionalHeaders() {} },
    safePost() {},
    async safeGet(path) {
      assert.equal(path, '/wham/predictions/config');
      return { is_enabled: options.server ?? true, prompt: 'Suggest', prompt_version: '1' };
    },
  };
  const entry = await import('data:text/javascript,export function loader(){}');
  entry.loader.m = {};
  entry.loader.c = {
    services: { exports: { appServices: services, setAppServices() {} } },
    client: { exports: { client } },
  };
  const document = {
    removeEventListener() {},
    createElement: () => ({ append() {}, setAttribute() {}, remove() {} }),
    querySelectorAll: selector => selector.startsWith('script') ? [{ src: 'data:text/javascript,export function loader(){}' }] : [],
  };
  class Observer {
    observe() {
      if (options.failMount) throw new Error('挂载失败');
    }
    disconnect() {}
  }
  let extension;
  const define = definition => {
    assert.equal(extension, undefined);
    extension = definition;
  };
  // 模拟宿主经典脚本包装和资源回收，实际执行待打包的 desktop.js
  const controller = new AbortController();
  const disposers = new Set();
  const stop = () => {
    controller.abort();
    for (const dispose of disposers) dispose();
    disposers.clear();
  };
  const restore = [];
  t.after(() => {
    stop();
    for (const undo of restore) undo();
  });
  for (const [key, value] of Object.entries({ define, document, MutationObserver: Observer })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    globalThis[key] = value;
    restore.push(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  await import('../desktop.js?test=' + crypto.randomUUID());
  try {
    await extension.activate({ signal: controller.signal, track: dispose => disposers.add(dispose) });
  } catch (error) {
    assert.equal(services.cumberbatch, original);
    throw error;
  }
  const adapter = services.cumberbatch;
  assert.notEqual(adapter, original);
  return { calls, handlers, services, original, adapter, stop,
    request: (trigger = 'live') => adapter.requestUserMessagePrediction({ ...target, generationTrigger: trigger }) };
}

test('同时触发实时与历史推荐只生成一次，仅使用最近一轮文本', async t => {
  const f = await fixture(t);
  const [a, b] = await Promise.all([f.request(), f.request('catch_up')]);
  assert.equal(a, b);
  assert.equal(a.text, '补上回归测试');
  assert.equal(a.sourceTurnId, 'turn');
  assert.equal(f.calls.length, 1);
  const [call] = f.calls;
  assert.equal(call.hostId, 'local');
  assert.equal(call.model, 'selected');
  assert.equal(call.threadSource, 'composer_predictions');
  assert.deepEqual(JSON.parse(call.input).messages, [
    { role: 'user', text: '检查代码' }, { role: 'assistant', text: '已检查' },
  ]);
});

test('原版服务商、新会话和缓存读取保持原行为，停用恢复原服务', async t => {
  const f = await fixture(t, { provider: 'openai' });
  assert.equal((await f.request()).text, '来自原版');
  assert.equal(f.adapter.requestNewThreadPrediction(), 'native');
  assert.equal(f.adapter.readCachedUserMessagePrediction(), 'cached');
  assert.equal(f.calls.length, 0);
  f.stop();
  assert.equal(f.services.cumberbatch, f.original);
});

test('设置关闭、服务端关闭、计划模式和未完成轮次均不生成', async t => {
  for (const options of [{ enabled: false }, { server: false }, { mode: 'plan' }, { status: 'inProgress' }, { status: 'failed' }]) {
    const f = await fixture(t, options);
    assert.equal(await f.request(), null);
    assert.equal(f.calls.length, 0);
    f.stop();
  }
});

test('目录与会话提供商不一致时不发送内容', async t => {
  const f = await fixture(t, { directoryProvider: 'different' });
  await assert.rejects(f.request(), /provider 不一致/);
  assert.equal(f.calls.length, 0);
});

test('新轮次、关闭设置、账号变化、断连及停用后丢弃迟到结果', async t => {
  for (const event of ['turn/started', 'account/updated', 'setting', 'disconnect', 'disable', 'stale']) {
    const started = Promise.withResolvers();
    const output = Promise.withResolvers();
    const options = { output() { started.resolve(); return output.promise; } };
    const f = await fixture(t, options);
    const pending = f.request();
    await started.promise;
    if (event === 'disable') f.stop();
    else if (event === 'setting') f.handlers.setting({ effective: false });
    else if (event === 'disconnect') f.handlers.broken();
    else if (event === 'stale') options.latest = 'new';
    else f.handlers.notify({ method: event, params: { threadId: 'thread' } });
    output.resolve('{"suggestion":"过期"}');
    assert.equal(await pending, null);
    assert.equal(f.handlers.released, true);
    f.stop();
  }
});

test('停用时保留后来接管的服务', async t => {
  const f = await fixture(t);
  const other = {};
  f.services.cumberbatch = other;
  f.stop();
  assert.equal(f.services.cumberbatch, other);
});

test('旧版推荐服务正在运行时拒绝重复接管', async t => {
  await assert.rejects(fixture(t, { legacy: true }), /先停用旧版/);
});

test('停用时即使首个设置读取未完成也不会开始生成', async t => {
  const setting = Promise.withResolvers();
  const f = await fixture(t, { readSetting: () => setting.promise });
  const pending = f.request();
  f.stop();
  setting.resolve({ effective: true });
  assert.equal(await pending, null);
  assert.equal(f.calls.length, 0);
});

test('读取源消息期间切换服务商不会将内容发到其他模型', async t => {
  const options = { beforeReadTurn() { options.provider = 'changed'; } };
  const f = await fixture(t, options);
  assert.equal(await f.request(), null);
  assert.equal(f.calls.length, 0);
});

test('控件初始化失败立即归还原版推荐服务', async t => {
  await assert.rejects(fixture(t, { failMount: true }), /挂载失败/);
});

test('关闭期间未生成的空结果不影响重新开启后的同一轮推荐', async t => {
  const options = { enabled: false };
  const f = await fixture(t, options);
  assert.equal(await f.request(), null);
  options.enabled = true;
  f.handlers.setting({ effective: true });
  assert.equal((await f.request()).text, '补上回归测试');
  assert.equal(f.calls.length, 1);
});

test('无效响应不会在异常中回显模型正文，也不会重复生成', async t => {
  const f = await fixture(t, { output: () => 'private-response' });
  await assert.rejects(f.request(), { message: '推荐提示词未返回有效 JSON' });
  await assert.rejects(f.request('catch_up'), { message: '推荐提示词未返回有效 JSON' });
  assert.equal(f.calls.length, 1);
});
