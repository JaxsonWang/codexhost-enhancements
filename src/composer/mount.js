import { resolveComposerAdapters } from './bindings.js';
import { adaptSlider } from './presets.js';
import { adaptTitle } from './titles.js';

// 按分包加载进度挂接两个独立功能，不阻塞推荐服务和宿主的激活期限
export function mountComposer(loader, services) {
  if (!loader.m) {
    console.warn('[CodexHost Enhancements] 模块工厂不可用，无法接入模型预设和会话标题');
    return () => {};
  }
  const status = { slider: { applied: 0 }, title: { applied: 0, fallback: 0 } };
  let undoSlider;
  let undoTitle;
  let timer;
  let moduleCount = -1;
  let titleAvailable = false;
  const deadline = Date.now() + 15000;
  // 首次在空白窗口启用时，会话相关分包可能等打开会话才加载
  function onInteraction() {
    if (timer === undefined) timer = setTimeout(attach, 250);
  }
  function attach() {
    timer = undefined;
    const count = Object.keys(loader.c).length;
    if (count !== moduleCount || (!undoTitle && services.threadMetadataGeneration && !titleAvailable)) {
      titleAvailable = !!services.threadMetadataGeneration;
      moduleCount = count;
      const adapters = resolveComposerAdapters(loader);
      if (!undoSlider) {
        try { undoSlider = adaptSlider(adapters.slider(), status.slider); }
        catch { /* 等待模型选择器分包 */ }
      }
      if (!undoTitle && services.threadMetadataGeneration) {
        try { undoTitle = adaptTitle(services, adapters.title(), status.title); }
        catch { /* 等待标题服务分包 */ }
      }
    }
    if (undoSlider && undoTitle) {
      document.removeEventListener('click', onInteraction, true);
      return;
    }
    if (Date.now() < deadline) {
      timer = setTimeout(attach, 250);
    } else {
      document.addEventListener('click', onInteraction, true);
    }
  }
  attach();
  return () => {
    clearTimeout(timer);
    document.removeEventListener('click', onInteraction, true);
    undoTitle?.();
    undoSlider?.();
  };
}
