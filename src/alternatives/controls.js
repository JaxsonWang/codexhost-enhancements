import { matchesThread } from '../runtime/turns.js';

// 桌面端公开在回答节点上的主机、会话和源轮次标识，避免遍历 React 内部对象
export function mountAlternatives(api, alternatives) {
  const root = document.createElement('div');
  root.className = 'de-alternative';
  const generate = document.createElement('button');
  generate.type = 'button';
  generate.title = '使用当前模型再生成一次，会额外消耗额度';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  const text = document.createElement('div');
  text.className = 'de-answer';
  text.dir = 'auto';
  details.append(summary, text);
  root.append(generate, status, details);
  let current;
  let timer;
  let disposed = false;

  function isCurrent() {
    if (!current?.owner.isConnected) return false;
    const data = current.owner.dataset;
    return data.responseUpdateHost === current.target.hostId
      && data.responseUpdateThread === current.target.threadId
      && data.responseUpdateTurn === current.target.latestTurnId;
  }

  function render() {
    if (!current?.eligible || !isCurrent()) return;
    const job = alternatives.read(current.target);
    const answer = job?.answer;
    generate.hidden = !!answer;
    generate.disabled = !!job?.pending;
    generate.textContent = job?.pending ? '正在生成备选回答…' : '生成备选回答';
    status.textContent = job?.manual && job.error ? job.error : '';
    details.hidden = !answer;
    if (answer && current.answer !== answer) {
      summary.textContent = '备选回答 · ' + answer.model;
      text.textContent = answer.text;
      details.open = job.manual;
      current.answer = answer;
    }
    if (root.parentElement !== current.owner) api.dom.mount(root, current.owner);
  }

  function detach() {
    current?.controller.abort();
    current = undefined;
    root.remove();
    text.textContent = '';
    summary.textContent = '';
    details.open = false;
  }

  async function refresh() {
    timer = undefined;
    if (disposed) return;
    const threadIds = new Set([...document.querySelectorAll('[data-above-composer-conversation-id]')]
      .map(element => element.dataset.aboveComposerConversationId));
    const nodes = document.querySelectorAll('[data-final-response][data-response-update-thread][data-response-update-turn]');
    const owner = [...nodes].reverse().find(node => threadIds.has(node.dataset.responseUpdateThread)
      && node.dataset.responseUpdateHost && node.getClientRects().length);
    if (!owner) return detach();
    const { responseUpdateHost: hostId, responseUpdateThread: threadId, responseUpdateTurn: latestTurnId } = owner.dataset;
    const target = { hostId, threadId, latestTurnId };
    const key = alternatives.keyOf(target);
    if (current?.owner === owner && current.key === key) {
      if (current.eligible && !root.isConnected) render();
      return;
    }
    detach();
    const control = { key, target, owner, controller: new AbortController() };
    current = control;
    try {
      const eligible = await alternatives.eligible(target, control.controller.signal);
      if (current !== control || disposed || !owner.isConnected) return;
      control.eligible = eligible;
      render();
    } catch {
      if (current === control) detach();
    }
  }

  function schedule() {
    if (!disposed && timer === undefined) timer = setTimeout(refresh, 160);
  }
  generate.onclick = () => {
    if (current?.eligible && isCurrent()) alternatives.request(current.target);
  };
  const unsubscribe = alternatives.listen((hostId, threadId) => {
    if (disposed) return;
    if (current && !matchesThread(current.target, hostId, threadId)) return;
    if (current?.eligible && alternatives.read(current.target)) render();
    else detach();
    schedule();
  });
  const observer = new MutationObserver(records => {
    if (current && !isCurrent()) detach();
    if (records.some(record => !root.contains(record.target))) schedule();
  });
  observer.observe(document.body, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['data-final-response', 'data-response-update-host', 'data-response-update-thread',
      'data-response-update-turn', 'data-above-composer-conversation-id'],
  });
  refresh();
  return () => {
    disposed = true;
    observer.disconnect();
    unsubscribe();
    clearTimeout(timer);
    detach();
    generate.onclick = null;
  };
}
