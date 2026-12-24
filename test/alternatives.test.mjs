import test from 'node:test';
import assert from 'node:assert/strict';
import { createDesktopService } from '../src/runtime/desktop.js';

function samplingFixture(t, options = {}) {
  const target = { hostId: 'local', threadId: 'chat', latestTurnId: 'turn-A' };
  const calls = [];
  const listeners = {};
  const turn = {
    turnId: target.latestTurnId, status: 'completed', params: { model: 'primary' },
    items: [{ type: 'agentMessage', phase: 'final_answer', text: '原回答' }],
    ...options.turn,
  };
  const manager = {
    dup() { return this; },
    onRpcBroken(cb) { listeners.disconnect = cb; },
    async subscribe({ type, listener }) { listeners[type] = listener; },
    async getCachedConversationMetadata() {
      return { historyAttached: true, modelProvider: 'custom', latestTurnId: target.latestTurnId, latestModel: 'primary', ...options.meta };
    },
    async getThreadExecutionState() { return { inProgress: false, ...options.execution }; },
    async getConversation() { return { turnHistory: { entitiesByKey: { A: turn } }, ...options.conversation }; },
    async sendRequest(method, params) {
      calls.push({ method, params });
      if (method === 'model/list') {
        assert.equal(params.modelProvider, 'custom');
        if (params.cursor == null) return { data: [{ model: 'primary' }], nextCursor: 'next' };
        if (options.repeatCursor) return { data: [], nextCursor: 'next' };
        return { data: [{ id: 'secondary' }] };
      }
      assert.equal(method, 'thread/sample');
      if (options.generate) return options.generate();
      return { sourceTurnId: target.latestTurnId, text: '另一份回答' };
    },
  };
  const adapter = createDesktopService({
    managers: { open: async () => ({ status: 'ready', manager }) },
    lifecycle: { async subscribeConnectionState(cb) { cb('local', { state: 'connected' }); } },
    settings: { async subscribe() {} },
    getPolicy: () => null,
  });
  t.after(adapter.dispose);
  return { ...adapter.alternatives, start: adapter.start, stop: adapter.dispose, target, calls, listeners,
    sampleCalls: () => calls.filter(call => call.method === 'thread/sample') };
}

test('手动沿用当前模型，同轮点击和自动事件合并，结果只留在当前窗口', async t => {
  const f = samplingFixture(t);
  const a = f.request(f.target);
  assert.equal(a, f.request(f.target, { primary: 'secondary' }));
  await a;
  assert.deepEqual(f.read(f.target).answer, { model: 'primary', text: '另一份回答' });
  const [{ params }] = f.sampleCalls();
  assert.equal(params.threadId, 'chat');
  assert.equal(params.expectedTurnId, 'turn-A');
  assert.equal(params.turnTrigger, 'final_answer_resampling');
  assert.equal(params.disableMcp, true);
  await f.request(f.target);
  assert.equal(f.sampleCalls().length, 1);
  f.stop();
  assert.equal(f.read(f.target), undefined);
});

test('自动备选只由配置映射触发，翻页确认目标模型并合并重复事件', async t => {
  const f = samplingFixture(t);
  await f.start();
  await f.eligible(f.target, new AbortController().signal);
  const event = { conversationId: 'chat', turnId: 'turn-A', status: 'completed' };
  f.listeners.event(event);
  assert.equal(f.read(f.target), undefined);
  const previous = globalThis.__STATSIG__;
  t.after(() => { globalThis.__STATSIG__ = previous; });
  globalThis.__STATSIG__ = { firstInstance: { getDynamicConfig: () => ({ value: { models: { primary: 'secondary' } } }) } };
  f.listeners.event({ ...event, hasPendingContinuation: true });
  assert.equal(f.read(f.target), undefined);
  f.listeners.event(event);
  f.listeners.event(event);
  await f.read(f.target).promise;
  assert.equal(f.read(f.target).answer.model, 'secondary');
  assert.deepEqual(f.calls.map(c => c.method), ['model/list', 'model/list', 'thread/sample']);
});

test('原版、子会话、后台任务、未完成或受限轮次及未知模型不采样', async t => {
  for (const options of [
    { meta: { modelProvider: 'openai' } }, { meta: { ephemeral: true } }, { meta: { latestTurnId: 'other' } },
    { conversation: { parentThreadId: 'root' } }, { turn: { automationKind: 'scheduled' } },
    { turn: { status: 'failed' } }, { turn: { finalAnswerSample: {} } },
    { execution: { hasMisalignmentPolicyViolation: true } }, { execution: { inProgress: true } },
    { turn: { items: [{ type: 'modelRerouted' }] } }, { mapping: { primary: 'unknown' } },
  ]) {
    const f = samplingFixture(t, options);
    await f.request(f.target, options.mapping);
    assert.equal(f.sampleCalls().length, 0);
    f.stop();
  }
});

test('迟到的备选回答无法跨越轮次、账号、断线、停用或服务商切换', async t => {
  for (const mode of ['turn/started', 'account/updated', 'disconnect', 'stop', 'provider', 'wrong-turn']) {
    const started = Promise.withResolvers();
    const wait = Promise.withResolvers();
    const options = { generate() { started.resolve(); return wait.promise; } };
    const f = samplingFixture(t, options);
    const pending = f.request(f.target);
    await started.promise;
    if (mode === 'provider') options.meta = { modelProvider: 'new-provider' };
    else if (mode === 'stop') f.stop();
    else if (mode === 'disconnect') f.listeners.disconnect();
    else if (mode !== 'wrong-turn') f.listeners.notification({ method: mode, params: { threadId: 'chat' } });
    wait.resolve({ sourceTurnId: mode === 'wrong-turn' ? 'wrong' : 'turn-A', text: '已过期' });
    await pending;
    assert.ok(!f.read(f.target)?.answer);
  }
});

test('模型目录重复分页时停止读取且不触发计费请求', async t => {
  const f = samplingFixture(t, { repeatCursor: true });
  await f.request(f.target, { primary: 'secondary' });
  assert.equal(f.calls.length, 2);
  assert.equal(f.sampleCalls().length, 0);
  assert.equal(f.read(f.target).pending, false);
});
