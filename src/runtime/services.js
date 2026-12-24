// CodexHost 在桌面适配器就绪后激活插件，此时可从已加载的入口模块定位服务
export async function resolveServices(signal) {
  const scripts = document.querySelectorAll('script[type="module"][src]');
  const modules = await Promise.all([...scripts].map(script => import(script.src)));
  const loaders = new Set(modules.flatMap(module => Object.values(module))
    .filter(value => typeof value === 'function' && value.c && typeof value.c === 'object'));
  if (loaders.size !== 1) throw new Error('无法唯一识别 ChatGPT 模块加载器');
  const [loader] = loaders;
  const entries = Object.values(loader.c).map(module => module.exports)
    .filter(value => value && (typeof value === 'object' || typeof value === 'function'));
  const host = entries.find(value => Object.hasOwn(value, 'appServices') && Object.hasOwn(value, 'setAppServices'));
  const services = host?.appServices;
  if (typeof services?.cumberbatch?.requestUserMessagePrediction !== 'function'
    || !services.appServerManagers || !services.appServerLifecycle || !services.settings || !services.textGeneration) {
    throw new Error('当前 ChatGPT 版本缺少推荐服务或文本生成服务');
  }
  // 仅使用桌面端已有的授权请求客户端
  const clients = new Set(entries.flatMap(value => [value, ...Object.values(value)])
    .filter(value => value && typeof value === 'object' && Object.hasOwn(value, 'defaults')
      && typeof value.defaults?.getRequestSignal === 'function'
      && typeof value.defaults?.getAdditionalHeaders === 'function'
      && typeof value.safeGet === 'function' && typeof value.safePost === 'function'));
  if (clients.size !== 1) throw new Error('无法唯一识别推荐配置客户端');
  signal.throwIfAborted();
  const [client] = clients;
  return { services, client, loader };
}
