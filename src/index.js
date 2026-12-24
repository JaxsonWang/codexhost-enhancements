import { mountAlternatives } from './alternatives/controls.js';
import { mountComposer } from './composer/mount.js';
import { createDesktopService } from './runtime/desktop.js';
import { resolveServices } from './runtime/services.js';

const owner = Symbol.for('desktop-enhancements.predictions');

async function activate(api) {
  if (globalThis.__CHATGPT_PREDICTION_HOOK__?.ready) {
    throw new Error('ChatGPTHooks 已接管推荐提示词，请勿重复启用');
  }
  const { services, client, loader } = await resolveServices(api.signal);
  const original = services.cumberbatch;
  // 单功能版没有标记，保留对其已发布脚本的识别
  if (Object.hasOwn(original, owner)
    || Function.prototype.toString.call(original.requestUserMessagePrediction).includes('jobs.has(key)')) {
    throw new Error('请先停用旧版「推荐提示词」或重复实例，再启用 CodexHost 增强');
  }

  const adapter = createDesktopService({
    original,
    managers: services.appServerManagers,
    lifecycle: services.appServerLifecycle,
    settings: services.settings,
    textGeneration: services.textGeneration,
    requestConfig: signal => client.safeGet('/wham/predictions/config', {
      signal, retry: 'never', expectedErrorStatuses: [401, 403, 404, 429, 503],
    }),
    getPolicy: () => globalThis.__STATSIG__?.firstInstance?.getDynamicConfig('codex-app-cumberbatch-mod-policy')?.value,
  });
  Object.defineProperty(adapter.service, owner, { value: true });

  // 注册清理后再等待 RPC，激活超时、安装失败和正常停用都走同一条路径
  let unmountComposer;
  let unmountAlternatives;
  function dispose() {
    unmountAlternatives?.();
    unmountComposer?.();
    if (services.cumberbatch === adapter.service) services.cumberbatch = original;
    adapter.dispose();
  }

  api.track(dispose);
  try {
    await adapter.start();
    api.signal.throwIfAborted();
    if (services.cumberbatch !== original) throw new Error('推荐服务已变更，未覆盖其他适配');
    services.cumberbatch = adapter.service;
    unmountComposer = mountComposer(loader, services);
    unmountAlternatives = mountAlternatives(api, adapter.alternatives);
  } catch (error) {
    dispose();
    throw error;
  }
}

define({ activate });
