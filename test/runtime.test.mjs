import test from 'node:test';
import assert from 'node:assert/strict';
import { createHosts } from '../src/runtime/hosts.js';
import { createModeration } from '../src/runtime/moderation.js';
import { subscribe } from '../src/runtime/rpc.js';

test('在订阅建立期间停用，Future 和迟到的租约各释放一次', async () => {
  const controller = new AbortController();
  const opened = Promise.withResolvers();
  const released = [];
  opened.promise[Symbol.dispose] = () => released.push('future');
  const pending = subscribe(opened.promise, controller.signal);
  controller.abort();
  assert.deepEqual(released, ['future']);
  opened.resolve({ [Symbol.dispose]() { released.push('lease'); } });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(released, ['future', 'lease']);
});

test('重连后拒收旧连接通知，旧断线回调不会关闭新连接', async t => {
  const delivered = [];
  const closed = [];
  const opened = [];
  const hosts = createHosts({
    managers: {
      async open() {
        const manager = {
          dup() { return this; },
          onRpcBroken(cb) { this.breakConnection = cb; },
          async subscribe({ type, listener }) { this[type] = listener; },
          [Symbol.dispose]() { closed.push(this); },
        };
        opened.push(manager);
        return { status: 'ready', manager };
      },
    },
    onNotification: (_, value) => delivered.push(value),
    onCompleted: (_, value) => delivered.push(value),
    onClosed() {},
  });
  t.after(hosts.dispose);
  const [{ manager: first }, same] = await Promise.all([hosts.hostFor('local'), hosts.hostFor('local')]);
  assert.equal(first, same.manager);
  first.breakConnection();
  const { manager: second } = await hosts.hostFor('local');
  first.notification('old');
  first.event('old');
  first.breakConnection();
  second.notification('new');
  second.event('complete');
  assert.deepEqual(delivered, ['new', 'complete']);
  assert.deepEqual(closed, [first]);
  assert.equal(opened.length, 2);
  hosts.dispose();
  assert.deepEqual(closed, [first, second]);
  await assert.rejects(hosts.hostFor('local'), { name: 'AbortError' });
});

test('内容过滤按主机和轮次隔离，断连与账号切换清除对应状态', () => {
  const policy = createModeration(() => ({ ubl: ['blocked'], st: { category: 0.8 } }));
  const target = { hostId: 'local', threadId: 'thread', latestTurnId: 'turn' };
  const remote = { ...target, hostId: 'remote' };
  const append = (hostId, result) => policy.record(hostId, {
    threadId: 'thread', turnId: 'turn',
    metadata: { prompt: { input: { outputs: [{ results: [result] }] } } },
  });
  append('local', { labels: ['blocked'] });
  assert.equal(policy.isSuppressed(target), true);
  assert.equal(policy.isSuppressed(remote), false);
  assert.equal(policy.isSuppressed({ ...target, latestTurnId: 'new' }), false);
  append('remote', { _modapi_scores: { category: 0.8 } });
  policy.clear('local');
  assert.equal(policy.isSuppressed(target), false);
  assert.equal(policy.isSuppressed(remote), true);
  policy.clear();
  assert.equal(policy.isSuppressed(remote), false);
});
