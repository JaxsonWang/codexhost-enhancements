import { rpc } from '../runtime/rpc.js';
import { matchesThread, maxTurns, turnKey } from '../runtime/turns.js';

// 沿用 ChatGPTHooks 的 thread/sample 协议，宿主热加载时原版会话订阅已经建立，
// 由插件单独保存备选，避免替换或重建原版订阅
export function createAlternatives(hostFor, isSuppressed) {
  const jobs = new Map();
  const listeners = new Set();
  let disposed = false;

  function update(hostId, threadId) {
    for (const listener of listeners) listener(hostId, threadId);
  }

  function clear(hostId, threadId) {
    for (const [key, job] of jobs) {
      if (!matchesThread(job.target, hostId, threadId)) continue;
      jobs.delete(key);
      job.controller.abort();
    }
    if (!disposed) update(hostId, threadId);
  }

  async function inspect(manager, target, signal) {
    const [metadata, execution] = await Promise.all([
      rpc(manager.getCachedConversationMetadata(target.threadId), signal),
      rpc(manager.getThreadExecutionState(target.threadId), signal),
    ]);
    if (!metadata?.historyAttached || metadata.ephemeral || metadata.latestTurnId !== target.latestTurnId
      || !metadata.modelProvider || metadata.modelProvider === 'openai' || !execution || execution.inProgress
      || execution.hasMisalignmentPolicyViolation || isSuppressed(target)) return null;
    return metadata;
  }

  async function sample(job, mapping) {
    const { target, controller: { signal } } = job;
    const { manager } = await hostFor(target.hostId);
    signal.throwIfAborted();
    const metadata = await inspect(manager, target, signal);
    if (!metadata) return null;
    const conversation = await rpc(manager.getConversation(target.threadId), signal);
    if (!conversation || conversation.parentThreadId || conversation.source?.subAgent != null) return null;
    const turn = Object.values(conversation.turnHistory?.entitiesByKey ?? {})
      .find(item => item.turnId === target.latestTurnId);
    if (!turn || turn.status !== 'completed' || turn.automationKind || turn.finalAnswerSample
      || turn.items.some(item => item.type === 'modelRerouted')) return null;
    const final = turn.items.findLast(item => item.type === 'agentMessage' && item.phase === 'final_answer');
    if (!final?.text?.trim()) return null;
    const primary = turn.params?.collaborationMode?.settings?.model ?? turn.params?.model ?? metadata.latestModel;
    if (mapping && !Object.hasOwn(mapping, primary)) return null;
    const model = mapping ? mapping[primary] : primary;
    if (!primary || typeof model !== 'string' || !model) return null;

    const needed = new Set([primary, model]);
    const seen = new Set();
    let cursor = null;
    do {
      signal.throwIfAborted();
      if (seen.has(cursor)) throw new Error('模型目录返回重复分页游标');
      seen.add(cursor);
      const page = await rpc(manager.sendRequest('model/list', {
        modelProvider: metadata.modelProvider, includeHidden: true, cursor, limit: 100,
      }), signal);
      for (const candidate of page.data) {
        needed.delete(candidate.model);
        needed.delete(candidate.id);
      }
      cursor = page.nextCursor;
    } while (needed.size && cursor != null);
    if (needed.size) return null;

    const before = await inspect(manager, target, signal);
    if (before?.modelProvider !== metadata.modelProvider) return null;
    signal.throwIfAborted();
    const result = await rpc(manager.sendRequest('thread/sample', {
      threadId: target.threadId, expectedTurnId: target.latestTurnId, model,
      prompt: 'Write a fresh final answer to the latest user request using the conversation and any work already completed. Return only the final answer. Do not mention the previous answer or use any tools.',
      turnTrigger: 'final_answer_resampling', disableMcp: true,
    }, { timeoutMs: 30_000 }), signal);
    const after = await inspect(manager, target, signal);
    if (after?.modelProvider !== metadata.modelProvider || result.sourceTurnId !== target.latestTurnId) return null;
    if (typeof result.text !== 'string' || !result.text.trim()) throw new Error('备选回答为空');
    return { text: result.text, model };
  }

  function request(target, mapping) {
    if (disposed) return;
    const key = turnKey(target);
    const previous = jobs.get(key);
    if (previous && (mapping || previous.pending || previous.answer)) return previous.promise;
    if (!previous && jobs.size >= maxTurns) {
      const [oldest, job] = jobs.entries().next().value;
      jobs.delete(oldest);
      job.controller.abort();
      update(job.target.hostId, job.target.threadId);
    }
    const job = { target, controller: new AbortController(), pending: true, manual: !mapping };
    jobs.set(key, job);
    job.promise = sample(job, mapping).then(answer => {
      if (job.controller.signal.aborted) return;
      job.answer = answer;
      if (!answer) job.error = '当前轮次或模型不支持备选回答';
    }).catch(() => {
      job.error = '生成失败，请检查连接及模型对 thread/sample 的支持';
    }).finally(() => {
      job.pending = false;
      if (jobs.get(key) === job) update(target.hostId, target.threadId);
    });
    update(target.hostId, target.threadId);
    return job.promise;
  }

  return {
    request, keyOf: turnKey,
    read: target => jobs.get(turnKey(target)),
    async eligible(target, signal) {
      const { manager } = await hostFor(target.hostId);
      signal.throwIfAborted();
      return !!await inspect(manager, target, signal);
    },
    completed(hostId, event) {
      if (disposed || event.status !== 'completed' || event.hasPendingContinuation) return;
      const models = globalThis.__STATSIG__?.firstInstance?.getDynamicConfig('codex-app-final-answer-resampling')?.value?.models;
      if (models && Object.keys(models).length) {
        request({ hostId, threadId: event.conversationId, latestTurnId: event.turnId }, models);
      } else update(hostId, event.conversationId);
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clear,
    dispose() {
      disposed = true;
      listeners.clear();
      clear();
    },
  };
}
