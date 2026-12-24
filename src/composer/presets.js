export function adaptSlider({ family, native, presets, createFamily, config, provider, defaultProvider, excluded, reserved }, status) {
  const adapted = createFamily(family.scope, (graph, params, { get }) => graph.derived$(null, () => {
    const result = get(native, params);
    if (result != null || params.hostId !== 'local') return result;
    const { hostId, cwd } = params;
    const settings = get(config, { hostId, cwd })?.data;
    if (!settings || excluded(settings) || get(reserved, hostId)) return result;
    const active = get(provider, params.conversationId) ?? settings.model_provider;
    if (!active || active === defaultProvider) return result;
    // 仍由原版选择器检查账号和动态配置，由原版滑块按实际目录过滤模型、推理档位并去重
    const value = get(presets);
    if (value) status.applied++;
    return value;
  }));
  const keys = Reflect.ownKeys(adapted).filter(key => typeof adapted[key] === 'function');
  if (!keys.includes('read') || !keys.includes('resolve') ||
      keys.some(key => !Object.getOwnPropertyDescriptor(family, key)?.writable)) throw new Error('滑块选择器不可替换');
  const saved = keys.map(key => [key, family[key]]);
  for (const key of keys) family[key] = adapted[key];
  return () => {
    for (const [key, value] of saved) if (family[key] === adapted[key]) family[key] = value;
  };
}
