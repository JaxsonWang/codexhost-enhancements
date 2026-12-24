export function adaptTitle(services, { defaultProvider, preview, format, scope, account }, status) {
  const original = services.threadMetadataGeneration;
  let active = true;
  const prefix = format('', null);
  if (!prefix || typeof original?.generateTitle !== 'function') throw new Error('标题服务未就绪');
  function enrich(request) {
    if (!active) return request;
    const { prompt, modelProvider, hostId } = request;
    if (hostId !== 'local' || !modelProvider || modelProvider === defaultProvider || request.serviceName ||
        typeof prompt !== 'string' || !prompt.startsWith(prefix)) return request;
    const input = prompt.slice(prefix.length);
    if (!/https:\/\//i.test(input) || format(input, null) !== prompt) return request;
    const currentScope = scope();
    const isCurrent = account(currentScope);
    const read = preview(currentScope, input, hostId);
    if (!read) return request;
    return { ...request, prompt: async () => {
      if (!isCurrent()) return '';
      if (!active) return prompt;
      let text;
      try { text = await read(); } catch { /* 预览失败时继续使用原始标题提示词 */ }
      if (!isCurrent()) return '';
      if (!active || !text) { status.fallback++; return prompt; }
      status.applied++;
      return format(input, text);
    } };
  }
  const generateTitle = (request, ...args) => {
    let next = request;
    try { next = enrich(request); } catch { status.fallback++; }
    return original.generateTitle(next, ...args);
  };
  const proxy = new Proxy(original, {
    get(target, key) { return key === 'generateTitle' ? generateTitle : Reflect.get(target, key, target); },
  });
  services.threadMetadataGeneration = proxy;
  return () => {
    active = false;
    if (services.threadMetadataGeneration === proxy) services.threadMetadataGeneration = original;
  };
}
