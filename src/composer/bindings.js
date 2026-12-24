// 静态检查和运行时都只在单个模块里解析引用，不绑定分包、模块编号或导出名
function moduleBinding(source, pattern) {
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) throw new Error('无法唯一识别原版接口');
  const [, name, key] = matches[0];
  const imports = [...source.matchAll(/([$\w]+)\s*=\s*[$\w]+\(["']?([^"'()]+)["']?\)/g)]
    .filter(match => match[1] === name);
  if (imports.length !== 1) throw new Error('无法唯一识别原版模块引用');
  return { id: imports[0][2], key };
}

// 只统一识别时的文本，原版模块仍按打包时的调用方式执行
function normalizeModuleCalls(source) {
  return source.replace(/\(0,\s*([$\w]+\.[$\w]+)\)(?=\()/g, '$1');
}

function isSliderSource(source) {
  return source.includes('.presets.some') && source.includes('reasoning_effort') && source.includes('.model_provider');
}

function sliderContract(source) {
  source = normalizeModuleCalls(source);
  const binding = pattern => moduleBinding(source, pattern);
  const createFamily = binding(/([$\w]+)\.([$\w]+)\([$\w]+\.[$\w]+,\(([$\w]+),\{conversationId:[$\w]+,hostId:[$\w]+,cwd:[$\w]+\},\{get:[$\w]+\}\)=>\3\.derived\$\(null,\(\)=>\{/g);
  const config = binding(/\(([$\w]+)\.([$\w]+),\{hostId:[$\w]+,cwd:[$\w]+\}\)\.data/g);
  const provider = binding(/\(([$\w]+)\.([$\w]+),[$\w]+\)\?\?[$\w]+\.model_provider/g);
  const defaults = [...source.matchAll(/\.model_provider\?\?["']([^"']+)["']\)!==["']\1["']/g)];
  if (defaults.length !== 1) throw new Error('无法唯一识别预设的默认来源');
  const defaultProvider = defaults[0][1];
  const excluded = binding(/\|\|([$\w]+)\.([$\w]+)\([$\w]+\)\)return null/g);
  const reserved = binding(/return [$\w]+\(([$\w]+)\.([$\w]+),[$\w]+\)\?null:[$\w]+\([$\w]+\)/g);
  return { createFamily, config, provider, defaultProvider, excluded, reserved };
}

function isTitleSource(source) {
  return source.includes('readLinkPreview') && source.includes('threadMetadataGeneration') && source.includes('.generateTitle(');
}

function isTitleWindow(source) {
  return source.includes('getManagerForHost') && source.includes('runThreadModelSettingsUpdate') &&
    /target app window is not ready["']\);return [$\w]+\.scope\}/.test(source);
}

function isTitleFormat(source) {
  return source.includes('linked page preview') && source.includes('User prompt:');
}

function titleContract(source) {
  source = normalizeModuleCalls(source);
  const defaults = [...source.matchAll(/prompt:[$\w]+&&["']([^"']+)["']===[$\w]+\.request\.modelProvider\?/g)];
  if (defaults.length !== 1) throw new Error('无法唯一识别标题预览的默认来源');
  const preview = moduleBinding(source, /\.readLinkPreview\?\?([$\w]+)\.([$\w]+)\([$\w]+,[$\w]+,["']local["']\)/g);
  const account = moduleBinding(source, /\?([$\w]+)\.([$\w]+)\([$\w]+\):\(\)=>!0/g);
  return { defaultProvider: defaults[0][1], preview, account };
}

export function resolveComposerAdapters(loader) {
  const candidates = { slider: [], title: [], window: [], format: [] };
  for (const id of Object.keys(loader.c)) {
    const source = String(loader.m[id]);
    if (isSliderSource(source)) {
      candidates.slider.push({ id, source });
    }
    if (isTitleSource(source)) {
      candidates.title.push({ id, source });
    }
    if (isTitleWindow(source)) candidates.window.push(id);
    if (isTitleFormat(source)) candidates.format.push(id);
  }

  function unique(values) {
    if (values.length !== 1) throw new Error('无法唯一识别原版接口');
    return values[0];
  }

  function resolveBindings({ defaultProvider, ...bindings }) {
    const resolved = { defaultProvider };
    for (const [name, { id, key }] of Object.entries(bindings)) {
      const value = loader.c[id]?.exports?.[key];
      if (value == null) throw new Error('缺少原版依赖 ' + name);
      resolved[name] = value;
    }
    return resolved;
  }

  function slider() {
    const { id, source } = unique(candidates.slider);
    const values = Object.values(loader.c[id].exports);
    const family = unique(values.filter(v => v?.kind === 'readable-family'));
    const presets = unique(values.filter(v => v !== family && v?.scope === family.scope && typeof v.resolve === 'function'));
    const resolved = resolveBindings(sliderContract(source));
    // 原版 family 的方法闭包指向自身，浅拷贝后再委托会递归，单独实例化这个纯选择器模块保留原有分支
    const original = { exports: {} };
    loader.m[id](original, original.exports, loader);
    const native = unique(Object.values(original.exports).filter(v => v?.kind === family.kind));
    return { family, native, presets, ...resolved };
  }

  function title() {
    const { source } = unique(candidates.title);
    const { defaultProvider, preview, account } = resolveBindings(titleContract(source));
    if (typeof preview !== 'function' || typeof account !== 'function') throw new Error('标题预览依赖不可调用');
    const format = unique(Object.values(loader.c[unique(candidates.format)].exports).filter(value =>
      typeof value === 'function' && isTitleFormat(String(value))));
    const scope = unique(Object.values(loader.c[unique(candidates.window)].exports).filter(value =>
      typeof value === 'function' && String(value).includes('target app window') && String(value).endsWith('.scope}')));
    return { defaultProvider, preview, format, account, scope };
  }
  return { slider, title };
}
