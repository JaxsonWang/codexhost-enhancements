import { release, subscribe } from './rpc.js';

// 每个 host 共享一个 manager，旧连接的回调不得关闭重连后的新实例
export function createHosts({ managers, lifecycle, onNotification, onCompleted, onClosed }) {
  const hosts = new Map();
  const lifetime = new AbortController();

  function close(hostId) {
    const host = hosts.get(hostId);
    if (!host) return;
    hosts.delete(hostId);
    host.controller.abort();
    release(host.manager);
    onClosed(hostId);
  }

  async function open(hostId, host) {
    const { signal } = host.controller;
    const opening = managers.open(hostId);
    try {
      const opened = await opening;
      signal.throwIfAborted();
      if (opened.status !== 'ready') throw new Error('主机连接未就绪');
      host.manager = opened.manager.dup();
    } finally {
      release(opening);
    }

    const { manager } = host;
    manager.onRpcBroken(() => {
      if (!signal.aborted) close(hostId);
    });
    signal.throwIfAborted();
    await subscribe(manager.subscribe({
      type: 'notification', key: { hostId },
      methods: ['turn/started', 'turn/moderationMetadata', 'account/updated'],
      listener(notification) {
        if (!signal.aborted) onNotification(hostId, notification);
      },
    }), signal);

    // 未支持完成事件的主机仍可使用推荐和手动备选
    signal.throwIfAborted();
    try {
      await subscribe(manager.subscribe({
        type: 'event', key: { hostId }, event: 'turn-completed', includeCompletedTurn: true,
        listener(event) {
          if (!signal.aborted) onCompleted(hostId, event);
        },
      }), signal);
    } catch {
      signal.throwIfAborted();
      console.warn('[CodexHost Enhancements] 主机无法订阅自动备选回答');
    }
    signal.throwIfAborted();
    return { manager };
  }

  async function hostFor(hostId) {
    lifetime.signal.throwIfAborted();
    const existing = hosts.get(hostId);
    if (existing) return existing.ready;
    const host = { controller: new AbortController() };
    hosts.set(hostId, host);
    host.ready = open(hostId, host);
    try {
      return await host.ready;
    } catch (error) {
      if (hosts.get(hostId) === host) close(hostId);
      throw error;
    }
  }

  function start() {
    const { signal } = lifetime;
    signal.throwIfAborted();
    return subscribe(lifecycle.subscribeConnectionState((hostId, snapshot) => {
      if (signal.aborted) return;
      if (snapshot?.state !== 'connected') {
        close(hostId);
        return;
      }
      hostFor(hostId).catch(error => {
        if (!signal.aborted && error.name !== 'AbortError') {
          console.warn('[CodexHost Enhancements] 主机尚未就绪，将在实际请求时重新检查');
        }
      });
    }), signal);
  }

  function dispose() {
    lifetime.abort();
    for (const hostId of hosts.keys()) close(hostId);
  }
  return { hostFor, start, dispose };
}
