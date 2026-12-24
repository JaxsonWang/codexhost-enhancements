import { rpc, subscribe } from '../runtime/rpc.js';
import { generateText, parsePrediction } from './generation.js';
import { matchesThread, maxTurns, turnKey } from '../runtime/turns.js';

function transientNetworkCode(error) {
  for (const value of [error?.code, error?.cause?.code, error?.message, error?.cause?.message]) {
    if (typeof value !== 'string') continue;
    const match = /^(?:net::)?(ERR_CONNECTION_CLOSED|ERR_CONNECTION_RESET|ERR_NETWORK_CHANGED|ECONNRESET)$/.exec(value);
    if (match) return match[1];
  }
  return null;
}

// 复用原版禁用工具的短文本生成服务，始终按会话主机和 Provider 路由
export function createPredictions({ original, hostFor, settings, textGeneration, requestConfig, isSuppressed }) {
  const jobs = new Map();
  const lifetime = new AbortController();

  function clear(hostId, threadId) {
    for (const [key, job] of jobs) {
      if (!matchesThread(job.target, hostId, threadId)) continue;
      jobs.delete(key);
      job.controller.abort();
    }
  }

  async function enabled(signal) {
    signal.throwIfAborted();
    const setting = await rpc(settings.read('composer-predictions-enabled'), signal);
    return setting.effective === true;
  }

  async function isCurrent(manager, target, source, signal) {
    const [latest, execution] = await Promise.all([
      rpc(manager.getCachedConversationMetadata(target.threadId), signal),
      rpc(manager.getThreadExecutionState(target.threadId), signal),
    ]);
    return latest?.historyAttached && !latest.ephemeral && latest.latestTurnId === target.latestTurnId
      && latest.modelProvider === source.modelProvider && latest.cwd === source.cwd
      && execution && !execution.inProgress && !execution.hasMisalignmentPolicyViolation && !isSuppressed(target);
  }

  async function generate(job, callback) {
    const { target, controller: { signal } } = job;
    job.phase = 'settings';
    if (!(await enabled(signal))) {
      // 开关关闭期间没有生成过建议，重新打开后允许同轮触发
      if (jobs.get(turnKey(target)) === job) jobs.delete(turnKey(target));
      return null;
    }
    signal.throwIfAborted();
    job.phase = 'host';
    const { manager } = await hostFor(target.hostId);
    signal.throwIfAborted();
    job.phase = 'metadata';
    const metadata = await rpc(manager.getCachedConversationMetadata(target.threadId), signal);
    signal.throwIfAborted();
    if (!metadata || (metadata.modelProvider ?? 'openai') === 'openai') {
      return rpc(original.requestUserMessagePrediction(target, callback), signal);
    }
    if (!metadata.historyAttached || metadata.ephemeral || metadata.latestTurnId !== target.latestTurnId) return null;
    const [execution, conversation] = await Promise.all([
      rpc(manager.getThreadExecutionState(target.threadId), signal),
      rpc(manager.getConversation(target.threadId), signal),
    ]);
    if (!execution || execution.inProgress || execution.hasMisalignmentPolicyViolation || !conversation) return null;
    const info = {
      model: conversation.latestCollaborationMode?.settings?.model ?? metadata.latestModel,
      parentReasoningEffort: conversation.latestReasoningEffort,
      serviceTier: conversation.serviceTier,
      hostKind: target.hostId === 'local' ? 'local' : 'remote',
    };
    if (conversation.latestCollaborationMode?.mode === 'plan') {
      await callback?.({ ...info, reason: 'plan_mode' });
      return null;
    }
    job.phase = 'remote-config';
    let config;
    try { config = await requestConfig(signal); }
    catch (error) {
      if (!transientNetworkCode(error) || signal.aborted) throw error;
      // 仅重试一次幂等的配置 GET，模型生成不会因网络错误自动重复
      await new Promise(resolve => setTimeout(resolve, 200));
      signal.throwIfAborted();
      config = await requestConfig(signal);
    }
    signal.throwIfAborted();
    if (!config?.is_enabled || isSuppressed(target)) return null;
    if (config.unsupported_models?.includes(info.model)) {
      await callback?.({ ...info, reason: 'unsupported_model' });
      return null;
    }
    if (typeof config.prompt !== 'string' || typeof config.prompt_version !== 'string') {
      throw new Error('推荐提示词配置格式不兼容');
    }
    job.phase = 'provider-config';
    const configured = await rpc(manager.sendRequest('config/read', {
      cwd: metadata.cwd ?? null, includeLayers: false,
    }), signal);
    const savedConfig = configured.config;
    const profile = typeof savedConfig.profile === 'string' ? savedConfig.profiles?.[savedConfig.profile] : null;
    const configuredProvider = profile?.model_provider !== undefined ? profile.model_provider : savedConfig.model_provider;
    if ((configuredProvider ?? 'openai') !== metadata.modelProvider) {
      throw new Error('目录配置与会话的 provider 不一致，不能代替该会话生成推荐');
    }
    job.phase = 'source-turn';
    const turn = await rpc(manager.getLatestTurnMessages(target.threadId), signal);
    if (!turn || turn.turnId !== target.latestTurnId || turn.status !== 'completed') return null;
    const userText = (turn.input ?? []).filter(item => item.type === 'text').map(item => item.text).join('\n');
    const messages = [
      ...(userText ? [{ role: 'user', text: userText }] : []),
      ...(turn.response ? [{ role: 'assistant', text: turn.response }] : []),
    ];
    if (messages.length === 0) return null;
    if (!(await enabled(signal)) || isSuppressed(target)) return null;
    // 配置和消息读取可能耗时，发送前再次确认会话仍属于原服务商
    if (!(await isCurrent(manager, target, metadata, signal))) return null;
    signal.throwIfAborted();
    const started = performance.now();
    job.phase = 'generation-start';
    const output = await generateText(textGeneration, job, { metadata, info, config, messages });
    if (!(await enabled(signal)) || isSuppressed(target)) return null;
    if (!(await isCurrent(manager, target, metadata, signal))) return null;
    signal.throwIfAborted();
    job.phase = 'output';
    return parsePrediction(output, target, info, config, started);
  }

  const service = {
    getInternalConfig: (...args) => original.getInternalConfig(...args),
    getNewThreadPredictionCooldownMs: (...args) => original.getNewThreadPredictionCooldownMs(...args),
    isEnabledByRemoteConfig: (...args) => original.isEnabledByRemoteConfig(...args),
    requestNewThreadPrediction: (...args) => original.requestNewThreadPrediction(...args),
    readCachedUserMessagePrediction: (...args) => original.readCachedUserMessagePrediction(...args),

    async requestUserMessagePrediction(target, callback) {
      if (lifetime.signal.aborted) return null;
      const key = turnKey(target);
      const existing = jobs.get(key);
      if (existing) return existing.promise;

      // 先占用本轮，再异步读取设置，确保此时到达的取消事件也有效
      clear(target.hostId, target.threadId);
      if (jobs.size >= maxTurns) {
        const [oldest, previous] = jobs.entries().next().value;
        jobs.delete(oldest);
        previous.controller.abort();
      }
      const job = { target, controller: new AbortController() };
      jobs.set(key, job);
      job.promise = generate(job, callback).catch(error => {
        if (job.controller.signal.aborted) return null;
        console.error('[CodexHost Enhancements] 推荐生成失败', job.phase);
        throw error;
      });
      return job.promise;
    },
  };

  function start() {
    return subscribe(settings.subscribe('composer-predictions-enabled', value => {
      if (!value.effective) clear();
    }), lifetime.signal);
  }

  function dispose() {
    lifetime.abort();
    clear();
  }
  return { service, start, dispose, clear };
}
