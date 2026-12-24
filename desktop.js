// Generated from src/index.js by npm run build. MIT © 2026 JaxsonWang
(() => {
  // src/runtime/turns.js
  var maxTurns = 64;
  function turnKey({ hostId, threadId, latestTurnId }) {
    return JSON.stringify([hostId, threadId, latestTurnId]);
  }
  function matchesThread(target, hostId, threadId) {
    return (hostId == null || target.hostId === hostId) && (threadId == null || target.threadId === threadId);
  }

  // src/alternatives/controls.js
  function mountAlternatives(api, alternatives) {
    const root = document.createElement("div");
    root.className = "de-alternative";
    const generate = document.createElement("button");
    generate.type = "button";
    generate.title = "使用当前模型再生成一次，会额外消耗额度";
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const text = document.createElement("div");
    text.className = "de-answer";
    text.dir = "auto";
    details.append(summary, text);
    root.append(generate, status, details);
    let current;
    let timer;
    let disposed = false;
    function isCurrent() {
      if (!current?.owner.isConnected) return false;
      const data = current.owner.dataset;
      return data.responseUpdateHost === current.target.hostId && data.responseUpdateThread === current.target.threadId && data.responseUpdateTurn === current.target.latestTurnId;
    }
    function render() {
      if (!current?.eligible || !isCurrent()) return;
      const job = alternatives.read(current.target);
      const answer = job?.answer;
      generate.hidden = !!answer;
      generate.disabled = !!job?.pending;
      generate.textContent = job?.pending ? "正在生成备选回答…" : "生成备选回答";
      status.textContent = job?.manual && job.error ? job.error : "";
      details.hidden = !answer;
      if (answer && current.answer !== answer) {
        summary.textContent = "备选回答 · " + answer.model;
        text.textContent = answer.text;
        details.open = job.manual;
        current.answer = answer;
      }
      if (root.parentElement !== current.owner) api.dom.mount(root, current.owner);
    }
    function detach() {
      current?.controller.abort();
      current = void 0;
      root.remove();
      text.textContent = "";
      summary.textContent = "";
      details.open = false;
    }
    async function refresh() {
      timer = void 0;
      if (disposed) return;
      const threadIds = new Set([...document.querySelectorAll("[data-above-composer-conversation-id]")].map((element) => element.dataset.aboveComposerConversationId));
      const nodes = document.querySelectorAll("[data-final-response][data-response-update-thread][data-response-update-turn]");
      const owner2 = [...nodes].reverse().find((node) => threadIds.has(node.dataset.responseUpdateThread) && node.dataset.responseUpdateHost && node.getClientRects().length);
      if (!owner2) return detach();
      const { responseUpdateHost: hostId, responseUpdateThread: threadId, responseUpdateTurn: latestTurnId } = owner2.dataset;
      const target = { hostId, threadId, latestTurnId };
      const key = alternatives.keyOf(target);
      if (current?.owner === owner2 && current.key === key) {
        if (current.eligible && !root.isConnected) render();
        return;
      }
      detach();
      const control = { key, target, owner: owner2, controller: new AbortController() };
      current = control;
      try {
        const eligible = await alternatives.eligible(target, control.controller.signal);
        if (current !== control || disposed || !owner2.isConnected) return;
        control.eligible = eligible;
        render();
      } catch {
        if (current === control) detach();
      }
    }
    function schedule() {
      if (!disposed && timer === void 0) timer = setTimeout(refresh, 160);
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
    const observer = new MutationObserver((records) => {
      if (current && !isCurrent()) detach();
      if (records.some((record) => !root.contains(record.target))) schedule();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "data-final-response",
        "data-response-update-host",
        "data-response-update-thread",
        "data-response-update-turn",
        "data-above-composer-conversation-id"
      ]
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

  // src/composer/bindings.js
  function moduleBinding(source, pattern) {
    const matches = [...source.matchAll(pattern)];
    if (matches.length !== 1) throw new Error("无法唯一识别原版接口");
    const [, name, key] = matches[0];
    const imports = [...source.matchAll(/([$\w]+)\s*=\s*[$\w]+\(["']?([^"'()]+)["']?\)/g)].filter((match) => match[1] === name);
    if (imports.length !== 1) throw new Error("无法唯一识别原版模块引用");
    return { id: imports[0][2], key };
  }
  function normalizeModuleCalls(source) {
    return source.replace(/\(0,\s*([$\w]+\.[$\w]+)\)(?=\()/g, "$1");
  }
  function isSliderSource(source) {
    return source.includes(".presets.some") && source.includes("reasoning_effort") && source.includes(".model_provider");
  }
  function sliderContract(source) {
    source = normalizeModuleCalls(source);
    const binding = (pattern) => moduleBinding(source, pattern);
    const createFamily = binding(/([$\w]+)\.([$\w]+)\([$\w]+\.[$\w]+,\(([$\w]+),\{conversationId:[$\w]+,hostId:[$\w]+,cwd:[$\w]+\},\{get:[$\w]+\}\)=>\3\.derived\$\(null,\(\)=>\{/g);
    const config = binding(/\(([$\w]+)\.([$\w]+),\{hostId:[$\w]+,cwd:[$\w]+\}\)\.data/g);
    const provider = binding(/\(([$\w]+)\.([$\w]+),[$\w]+\)\?\?[$\w]+\.model_provider/g);
    const defaults = [...source.matchAll(/\.model_provider\?\?["']([^"']+)["']\)!==["']\1["']/g)];
    if (defaults.length !== 1) throw new Error("无法唯一识别预设的默认来源");
    const defaultProvider = defaults[0][1];
    const excluded = binding(/\|\|([$\w]+)\.([$\w]+)\([$\w]+\)\)return null/g);
    const reserved = binding(/return [$\w]+\(([$\w]+)\.([$\w]+),[$\w]+\)\?null:[$\w]+\([$\w]+\)/g);
    return { createFamily, config, provider, defaultProvider, excluded, reserved };
  }
  function isTitleSource(source) {
    return source.includes("readLinkPreview") && source.includes("threadMetadataGeneration") && source.includes(".generateTitle(");
  }
  function isTitleWindow(source) {
    return source.includes("getManagerForHost") && source.includes("runThreadModelSettingsUpdate") && /target app window is not ready["']\);return [$\w]+\.scope\}/.test(source);
  }
  function isTitleFormat(source) {
    return source.includes("linked page preview") && source.includes("User prompt:");
  }
  function titleContract(source) {
    source = normalizeModuleCalls(source);
    const defaults = [...source.matchAll(/prompt:[$\w]+&&["']([^"']+)["']===[$\w]+\.request\.modelProvider\?/g)];
    if (defaults.length !== 1) throw new Error("无法唯一识别标题预览的默认来源");
    const preview = moduleBinding(source, /\.readLinkPreview\?\?([$\w]+)\.([$\w]+)\([$\w]+,[$\w]+,["']local["']\)/g);
    const account = moduleBinding(source, /\?([$\w]+)\.([$\w]+)\([$\w]+\):\(\)=>!0/g);
    return { defaultProvider: defaults[0][1], preview, account };
  }
  function resolveComposerAdapters(loader) {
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
      if (values.length !== 1) throw new Error("无法唯一识别原版接口");
      return values[0];
    }
    function resolveBindings({ defaultProvider, ...bindings }) {
      const resolved = { defaultProvider };
      for (const [name, { id, key }] of Object.entries(bindings)) {
        const value = loader.c[id]?.exports?.[key];
        if (value == null) throw new Error("缺少原版依赖 " + name);
        resolved[name] = value;
      }
      return resolved;
    }
    function slider() {
      const { id, source } = unique(candidates.slider);
      const values = Object.values(loader.c[id].exports);
      const family = unique(values.filter((v) => v?.kind === "readable-family"));
      const presets = unique(values.filter((v) => v !== family && v?.scope === family.scope && typeof v.resolve === "function"));
      const resolved = resolveBindings(sliderContract(source));
      const original = { exports: {} };
      loader.m[id](original, original.exports, loader);
      const native = unique(Object.values(original.exports).filter((v) => v?.kind === family.kind));
      return { family, native, presets, ...resolved };
    }
    function title() {
      const { source } = unique(candidates.title);
      const { defaultProvider, preview, account } = resolveBindings(titleContract(source));
      if (typeof preview !== "function" || typeof account !== "function") throw new Error("标题预览依赖不可调用");
      const format = unique(Object.values(loader.c[unique(candidates.format)].exports).filter((value) => typeof value === "function" && isTitleFormat(String(value))));
      const scope = unique(Object.values(loader.c[unique(candidates.window)].exports).filter((value) => typeof value === "function" && String(value).includes("target app window") && String(value).endsWith(".scope}")));
      return { defaultProvider, preview, format, account, scope };
    }
    return { slider, title };
  }

  // src/composer/presets.js
  function adaptSlider({ family, native, presets, createFamily, config, provider, defaultProvider, excluded, reserved }, status) {
    const adapted = createFamily(family.scope, (graph, params, { get }) => graph.derived$(null, () => {
      const result = get(native, params);
      if (result != null || params.hostId !== "local") return result;
      const { hostId, cwd } = params;
      const settings = get(config, { hostId, cwd })?.data;
      if (!settings || excluded(settings) || get(reserved, hostId)) return result;
      const active = get(provider, params.conversationId) ?? settings.model_provider;
      if (!active || active === defaultProvider) return result;
      const value = get(presets);
      if (value) status.applied++;
      return value;
    }));
    const keys = Reflect.ownKeys(adapted).filter((key) => typeof adapted[key] === "function");
    if (!keys.includes("read") || !keys.includes("resolve") || keys.some((key) => !Object.getOwnPropertyDescriptor(family, key)?.writable)) throw new Error("滑块选择器不可替换");
    const saved = keys.map((key) => [key, family[key]]);
    for (const key of keys) family[key] = adapted[key];
    return () => {
      for (const [key, value] of saved) if (family[key] === adapted[key]) family[key] = value;
    };
  }

  // src/composer/titles.js
  function adaptTitle(services, { defaultProvider, preview, format, scope, account }, status) {
    const original = services.threadMetadataGeneration;
    let active = true;
    const prefix = format("", null);
    if (!prefix || typeof original?.generateTitle !== "function") throw new Error("标题服务未就绪");
    function enrich(request) {
      if (!active) return request;
      const { prompt, modelProvider, hostId } = request;
      if (hostId !== "local" || !modelProvider || modelProvider === defaultProvider || request.serviceName || typeof prompt !== "string" || !prompt.startsWith(prefix)) return request;
      const input = prompt.slice(prefix.length);
      if (!/https:\/\//i.test(input) || format(input, null) !== prompt) return request;
      const currentScope = scope();
      const isCurrent = account(currentScope);
      const read = preview(currentScope, input, hostId);
      if (!read) return request;
      return { ...request, prompt: async () => {
        if (!isCurrent()) return "";
        if (!active) return prompt;
        let text;
        try {
          text = await read();
        } catch {
        }
        if (!isCurrent()) return "";
        if (!active || !text) {
          status.fallback++;
          return prompt;
        }
        status.applied++;
        return format(input, text);
      } };
    }
    const generateTitle = (request, ...args) => {
      let next = request;
      try {
        next = enrich(request);
      } catch {
        status.fallback++;
      }
      return original.generateTitle(next, ...args);
    };
    const proxy = new Proxy(original, {
      get(target, key) {
        return key === "generateTitle" ? generateTitle : Reflect.get(target, key, target);
      }
    });
    services.threadMetadataGeneration = proxy;
    return () => {
      active = false;
      if (services.threadMetadataGeneration === proxy) services.threadMetadataGeneration = original;
    };
  }

  // src/composer/mount.js
  function mountComposer(loader, services) {
    if (!loader.m) {
      console.warn("[CodexHost Enhancements] 模块工厂不可用，无法接入模型预设和会话标题");
      return () => {
      };
    }
    const status = { slider: { applied: 0 }, title: { applied: 0, fallback: 0 } };
    let undoSlider;
    let undoTitle;
    let timer;
    let moduleCount = -1;
    let titleAvailable = false;
    const deadline = Date.now() + 15e3;
    function onInteraction() {
      if (timer === void 0) timer = setTimeout(attach, 250);
    }
    function attach() {
      timer = void 0;
      const count = Object.keys(loader.c).length;
      if (count !== moduleCount || !undoTitle && services.threadMetadataGeneration && !titleAvailable) {
        titleAvailable = !!services.threadMetadataGeneration;
        moduleCount = count;
        const adapters = resolveComposerAdapters(loader);
        if (!undoSlider) {
          try {
            undoSlider = adaptSlider(adapters.slider(), status.slider);
          } catch {
          }
        }
        if (!undoTitle && services.threadMetadataGeneration) {
          try {
            undoTitle = adaptTitle(services, adapters.title(), status.title);
          } catch {
          }
        }
      }
      if (undoSlider && undoTitle) {
        document.removeEventListener("click", onInteraction, true);
        return;
      }
      if (Date.now() < deadline) {
        timer = setTimeout(attach, 250);
      } else {
        document.addEventListener("click", onInteraction, true);
      }
    }
    attach();
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", onInteraction, true);
      undoTitle?.();
      undoSlider?.();
    };
  }

  // src/runtime/rpc.js
  function release(resource) {
    resource?.[Symbol.dispose]?.();
  }
  async function rpc(future, signal) {
    let released = false;
    const finish = () => {
      if (released) return;
      released = true;
      release(future);
    };
    signal?.addEventListener("abort", finish, { once: true });
    try {
      signal?.throwIfAborted();
      const value = await future;
      signal?.throwIfAborted();
      return value;
    } finally {
      signal?.removeEventListener("abort", finish);
      finish();
    }
  }
  async function subscribe(future, signal) {
    let lease;
    function close() {
      release(lease);
      release(future);
    }
    if (signal.aborted) {
      close();
      signal.throwIfAborted();
    }
    signal.addEventListener("abort", close, { once: true });
    try {
      lease = await future;
    } catch (error) {
      if (!signal.aborted) {
        signal.removeEventListener("abort", close);
        close();
      }
      throw error;
    }
    if (signal.aborted) {
      release(lease);
      signal.throwIfAborted();
    }
  }

  // src/alternatives/service.js
  function createAlternatives(hostFor, isSuppressed) {
    const jobs = /* @__PURE__ */ new Map();
    const listeners = /* @__PURE__ */ new Set();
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
        rpc(manager.getThreadExecutionState(target.threadId), signal)
      ]);
      if (!metadata?.historyAttached || metadata.ephemeral || metadata.latestTurnId !== target.latestTurnId || !metadata.modelProvider || metadata.modelProvider === "openai" || !execution || execution.inProgress || execution.hasMisalignmentPolicyViolation || isSuppressed(target)) return null;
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
      const turn = Object.values(conversation.turnHistory?.entitiesByKey ?? {}).find((item) => item.turnId === target.latestTurnId);
      if (!turn || turn.status !== "completed" || turn.automationKind || turn.finalAnswerSample || turn.items.some((item) => item.type === "modelRerouted")) return null;
      const final = turn.items.findLast((item) => item.type === "agentMessage" && item.phase === "final_answer");
      if (!final?.text?.trim()) return null;
      const primary = turn.params?.collaborationMode?.settings?.model ?? turn.params?.model ?? metadata.latestModel;
      if (mapping && !Object.hasOwn(mapping, primary)) return null;
      const model = mapping ? mapping[primary] : primary;
      if (!primary || typeof model !== "string" || !model) return null;
      const needed = /* @__PURE__ */ new Set([primary, model]);
      const seen = /* @__PURE__ */ new Set();
      let cursor = null;
      do {
        signal.throwIfAborted();
        if (seen.has(cursor)) throw new Error("模型目录返回重复分页游标");
        seen.add(cursor);
        const page = await rpc(manager.sendRequest("model/list", {
          modelProvider: metadata.modelProvider,
          includeHidden: true,
          cursor,
          limit: 100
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
      const result = await rpc(manager.sendRequest("thread/sample", {
        threadId: target.threadId,
        expectedTurnId: target.latestTurnId,
        model,
        prompt: "Write a fresh final answer to the latest user request using the conversation and any work already completed. Return only the final answer. Do not mention the previous answer or use any tools.",
        turnTrigger: "final_answer_resampling",
        disableMcp: true
      }, { timeoutMs: 3e4 }), signal);
      const after = await inspect(manager, target, signal);
      if (after?.modelProvider !== metadata.modelProvider || result.sourceTurnId !== target.latestTurnId) return null;
      if (typeof result.text !== "string" || !result.text.trim()) throw new Error("备选回答为空");
      return { text: result.text, model };
    }
    function request(target, mapping) {
      if (disposed) return;
      const key = turnKey(target);
      const previous = jobs.get(key);
      if (previous && (mapping || previous.pending || previous.answer)) return previous.promise;
      if (!previous && jobs.size >= maxTurns) {
        const [oldest, job2] = jobs.entries().next().value;
        jobs.delete(oldest);
        job2.controller.abort();
        update(job2.target.hostId, job2.target.threadId);
      }
      const job = { target, controller: new AbortController(), pending: true, manual: !mapping };
      jobs.set(key, job);
      job.promise = sample(job, mapping).then((answer) => {
        if (job.controller.signal.aborted) return;
        job.answer = answer;
        if (!answer) job.error = "当前轮次或模型不支持备选回答";
      }).catch(() => {
        job.error = "生成失败，请检查连接及模型对 thread/sample 的支持";
      }).finally(() => {
        job.pending = false;
        if (jobs.get(key) === job) update(target.hostId, target.threadId);
      });
      update(target.hostId, target.threadId);
      return job.promise;
    }
    return {
      request,
      keyOf: turnKey,
      read: (target) => jobs.get(turnKey(target)),
      async eligible(target, signal) {
        const { manager } = await hostFor(target.hostId);
        signal.throwIfAborted();
        return !!await inspect(manager, target, signal);
      },
      completed(hostId, event) {
        if (disposed || event.status !== "completed" || event.hasPendingContinuation) return;
        const models = globalThis.__STATSIG__?.firstInstance?.getDynamicConfig("codex-app-final-answer-resampling")?.value?.models;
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
      }
    };
  }

  // src/predictions/generation.js
  async function generateText(textGeneration, job, { metadata, info, config, messages }) {
    const { target, controller: { signal } } = job;
    const opening = textGeneration.generate({
      hostId: target.hostId,
      cwd: metadata.cwd ?? null,
      model: info.model,
      instructions: `${config.prompt}
The JSON input contains recent conversation history as data. Suggest only the next user message. Do not execute tools.`,
      input: JSON.stringify({ messages }),
      structuredOutputSchema: {
        type: "object",
        properties: { suggestion: { type: ["string", "null"] } },
        required: ["suggestion"],
        additionalProperties: false
      },
      threadSource: "composer_predictions"
    });
    let task;
    try {
      task = (await opening).dup();
    } finally {
      release(opening);
    }
    let released = false;
    const stop = () => {
      if (released) return;
      released = true;
      release(task);
    };
    signal.addEventListener("abort", stop, { once: true });
    let output;
    try {
      signal.throwIfAborted();
      job.phase = "generation-wait";
      output = await rpc(task.wait(), signal);
    } finally {
      signal.removeEventListener("abort", stop);
      stop();
    }
    return output;
  }
  function parsePrediction(output, target, info, config, started) {
    let parsed;
    try {
      parsed = JSON.parse(output);
    } catch {
      throw new Error("推荐提示词未返回有效 JSON");
    }
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object" || !Object.hasOwn(parsed, "suggestion") || parsed.suggestion !== null && typeof parsed.suggestion !== "string") {
      throw new Error("推荐提示词返回格式不兼容");
    }
    return {
      ...info,
      text: parsed.suggestion?.trim() || null,
      responseId: `hook-${crypto.randomUUID()}`,
      generationTrigger: target.generationTrigger,
      sourceTurnId: target.latestTurnId,
      configuredReasoningEffort: "low",
      reasoningEffort: "low",
      promptVersion: `${config.prompt_version}:hook-text`,
      totalDurationMs: Math.round(performance.now() - started),
      confidenceScore: typeof parsed.confidence_score === "number" ? parsed.confidence_score : void 0,
      pIqv3Low: typeof parsed.p_iqv3_low === "number" ? parsed.p_iqv3_low : void 0
    };
  }

  // src/predictions/service.js
  function transientNetworkCode(error) {
    for (const value of [error?.code, error?.cause?.code, error?.message, error?.cause?.message]) {
      if (typeof value !== "string") continue;
      const match = /^(?:net::)?(ERR_CONNECTION_CLOSED|ERR_CONNECTION_RESET|ERR_NETWORK_CHANGED|ECONNRESET)$/.exec(value);
      if (match) return match[1];
    }
    return null;
  }
  function createPredictions({ original, hostFor, settings, textGeneration, requestConfig, isSuppressed }) {
    const jobs = /* @__PURE__ */ new Map();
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
      const setting = await rpc(settings.read("composer-predictions-enabled"), signal);
      return setting.effective === true;
    }
    async function isCurrent(manager, target, source, signal) {
      const [latest, execution] = await Promise.all([
        rpc(manager.getCachedConversationMetadata(target.threadId), signal),
        rpc(manager.getThreadExecutionState(target.threadId), signal)
      ]);
      return latest?.historyAttached && !latest.ephemeral && latest.latestTurnId === target.latestTurnId && latest.modelProvider === source.modelProvider && latest.cwd === source.cwd && execution && !execution.inProgress && !execution.hasMisalignmentPolicyViolation && !isSuppressed(target);
    }
    async function generate(job, callback) {
      const { target, controller: { signal } } = job;
      job.phase = "settings";
      if (!await enabled(signal)) {
        if (jobs.get(turnKey(target)) === job) jobs.delete(turnKey(target));
        return null;
      }
      signal.throwIfAborted();
      job.phase = "host";
      const { manager } = await hostFor(target.hostId);
      signal.throwIfAborted();
      job.phase = "metadata";
      const metadata = await rpc(manager.getCachedConversationMetadata(target.threadId), signal);
      signal.throwIfAborted();
      if (!metadata || (metadata.modelProvider ?? "openai") === "openai") {
        return rpc(original.requestUserMessagePrediction(target, callback), signal);
      }
      if (!metadata.historyAttached || metadata.ephemeral || metadata.latestTurnId !== target.latestTurnId) return null;
      const [execution, conversation] = await Promise.all([
        rpc(manager.getThreadExecutionState(target.threadId), signal),
        rpc(manager.getConversation(target.threadId), signal)
      ]);
      if (!execution || execution.inProgress || execution.hasMisalignmentPolicyViolation || !conversation) return null;
      const info = {
        model: conversation.latestCollaborationMode?.settings?.model ?? metadata.latestModel,
        parentReasoningEffort: conversation.latestReasoningEffort,
        serviceTier: conversation.serviceTier,
        hostKind: target.hostId === "local" ? "local" : "remote"
      };
      if (conversation.latestCollaborationMode?.mode === "plan") {
        await callback?.({ ...info, reason: "plan_mode" });
        return null;
      }
      job.phase = "remote-config";
      let config;
      try {
        config = await requestConfig(signal);
      } catch (error) {
        if (!transientNetworkCode(error) || signal.aborted) throw error;
        await new Promise((resolve) => setTimeout(resolve, 200));
        signal.throwIfAborted();
        config = await requestConfig(signal);
      }
      signal.throwIfAborted();
      if (!config?.is_enabled || isSuppressed(target)) return null;
      if (config.unsupported_models?.includes(info.model)) {
        await callback?.({ ...info, reason: "unsupported_model" });
        return null;
      }
      if (typeof config.prompt !== "string" || typeof config.prompt_version !== "string") {
        throw new Error("推荐提示词配置格式不兼容");
      }
      job.phase = "provider-config";
      const configured = await rpc(manager.sendRequest("config/read", {
        cwd: metadata.cwd ?? null,
        includeLayers: false
      }), signal);
      const savedConfig = configured.config;
      const profile = typeof savedConfig.profile === "string" ? savedConfig.profiles?.[savedConfig.profile] : null;
      const configuredProvider = profile?.model_provider !== void 0 ? profile.model_provider : savedConfig.model_provider;
      if ((configuredProvider ?? "openai") !== metadata.modelProvider) {
        throw new Error("目录配置与会话的 provider 不一致，不能代替该会话生成推荐");
      }
      job.phase = "source-turn";
      const turn = await rpc(manager.getLatestTurnMessages(target.threadId), signal);
      if (!turn || turn.turnId !== target.latestTurnId || turn.status !== "completed") return null;
      const userText = (turn.input ?? []).filter((item) => item.type === "text").map((item) => item.text).join("\n");
      const messages = [
        ...userText ? [{ role: "user", text: userText }] : [],
        ...turn.response ? [{ role: "assistant", text: turn.response }] : []
      ];
      if (messages.length === 0) return null;
      if (!await enabled(signal) || isSuppressed(target)) return null;
      if (!await isCurrent(manager, target, metadata, signal)) return null;
      signal.throwIfAborted();
      const started = performance.now();
      job.phase = "generation-start";
      const output = await generateText(textGeneration, job, { metadata, info, config, messages });
      if (!await enabled(signal) || isSuppressed(target)) return null;
      if (!await isCurrent(manager, target, metadata, signal)) return null;
      signal.throwIfAborted();
      job.phase = "output";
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
        clear(target.hostId, target.threadId);
        if (jobs.size >= maxTurns) {
          const [oldest, previous] = jobs.entries().next().value;
          jobs.delete(oldest);
          previous.controller.abort();
        }
        const job = { target, controller: new AbortController() };
        jobs.set(key, job);
        job.promise = generate(job, callback).catch((error) => {
          if (job.controller.signal.aborted) return null;
          console.error("[CodexHost Enhancements] 推荐生成失败", job.phase);
          throw error;
        });
        return job.promise;
      }
    };
    function start() {
      return subscribe(settings.subscribe("composer-predictions-enabled", (value) => {
        if (!value.effective) clear();
      }), lifetime.signal);
    }
    function dispose() {
      lifetime.abort();
      clear();
    }
    return { service, start, dispose, clear };
  }

  // src/runtime/hosts.js
  function createHosts({ managers, lifecycle, onNotification, onCompleted, onClosed }) {
    const hosts = /* @__PURE__ */ new Map();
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
        if (opened.status !== "ready") throw new Error("主机连接未就绪");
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
        type: "notification",
        key: { hostId },
        methods: ["turn/started", "turn/moderationMetadata", "account/updated"],
        listener(notification) {
          if (!signal.aborted) onNotification(hostId, notification);
        }
      }), signal);
      signal.throwIfAborted();
      try {
        await subscribe(manager.subscribe({
          type: "event",
          key: { hostId },
          event: "turn-completed",
          includeCompletedTurn: true,
          listener(event) {
            if (!signal.aborted) onCompleted(hostId, event);
          }
        }), signal);
      } catch {
        signal.throwIfAborted();
        console.warn("[CodexHost Enhancements] 主机无法订阅自动备选回答");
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
        if (snapshot?.state !== "connected") {
          close(hostId);
          return;
        }
        hostFor(hostId).catch((error) => {
          if (!signal.aborted && error.name !== "AbortError") {
            console.warn("[CodexHost Enhancements] 主机尚未就绪，将在实际请求时重新检查");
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

  // src/runtime/moderation.js
  function createModeration(getPolicy) {
    const moderation = /* @__PURE__ */ new Map();
    function record(hostId, { threadId, turnId, metadata }) {
      const key = turnKey({ hostId, threadId, latestTurnId: turnId });
      const entry = moderation.get(key) ?? { hostId, items: [] };
      entry.items.push(metadata);
      moderation.set(key, entry);
      if (moderation.size > maxTurns) moderation.delete(moderation.keys().next().value);
    }
    function clear(hostId) {
      for (const [key, entry] of moderation) {
        if (hostId == null || entry.hostId === hostId) moderation.delete(key);
      }
    }
    function isSuppressed(target) {
      const policy = getPolicy();
      if (!policy) return false;
      for (const metadata of moderation.get(turnKey(target))?.items ?? []) {
        for (const phase of ["prompt", "generation"]) {
          const labels = phase === "prompt" ? policy.ubl : policy.abl;
          for (const output of Object.values(metadata?.[phase] ?? {})) {
            for (const group of output.outputs ?? []) {
              for (const result of group.results ?? []) {
                if (result.labels?.some((label) => labels?.includes(label))) return true;
                if (phase === "prompt" && Object.entries(policy.st ?? {}).some(([name, threshold]) => typeof result._modapi_scores?.[name] === "number" && result._modapi_scores[name] >= threshold)) return true;
              }
            }
          }
        }
      }
      return false;
    }
    return { record, clear, isSuppressed };
  }

  // src/runtime/desktop.js
  function createDesktopService({ managers, lifecycle, getPolicy, ...options }) {
    const moderation = createModeration(getPolicy);
    const hosts = createHosts({
      managers,
      lifecycle,
      onNotification(hostId, { method, params }) {
        switch (method) {
          case "turn/started":
            clear(hostId, params.threadId);
            break;
          case "account/updated":
            clear();
            moderation.clear();
            break;
          case "turn/moderationMetadata":
            moderation.record(hostId, params);
            break;
        }
      },
      onCompleted: (hostId, event) => alternatives.completed(hostId, event),
      onClosed(hostId) {
        clear(hostId);
        moderation.clear(hostId);
      }
    });
    const predictions = createPredictions({ ...options, hostFor: hosts.hostFor, isSuppressed: moderation.isSuppressed });
    const alternatives = createAlternatives(hosts.hostFor, moderation.isSuppressed);
    function clear(hostId, threadId) {
      predictions.clear(hostId, threadId);
      alternatives.clear(hostId, threadId);
    }
    async function start() {
      await predictions.start();
      await hosts.start();
    }
    function dispose() {
      alternatives.dispose();
      predictions.dispose();
      hosts.dispose();
      moderation.clear();
    }
    return { service: predictions.service, start, dispose, alternatives };
  }

  // src/runtime/services.js
  async function resolveServices(signal) {
    const scripts = document.querySelectorAll('script[type="module"][src]');
    const modules = await Promise.all([...scripts].map((script) => import(script.src)));
    const loaders = new Set(modules.flatMap((module) => Object.values(module)).filter((value) => typeof value === "function" && value.c && typeof value.c === "object"));
    if (loaders.size !== 1) throw new Error("无法唯一识别 ChatGPT 模块加载器");
    const [loader] = loaders;
    const entries = Object.values(loader.c).map((module) => module.exports).filter((value) => value && (typeof value === "object" || typeof value === "function"));
    const host = entries.find((value) => Object.hasOwn(value, "appServices") && Object.hasOwn(value, "setAppServices"));
    const services = host?.appServices;
    if (typeof services?.cumberbatch?.requestUserMessagePrediction !== "function" || !services.appServerManagers || !services.appServerLifecycle || !services.settings || !services.textGeneration) {
      throw new Error("当前 ChatGPT 版本缺少推荐服务或文本生成服务");
    }
    const clients = new Set(entries.flatMap((value) => [value, ...Object.values(value)]).filter((value) => value && typeof value === "object" && Object.hasOwn(value, "defaults") && typeof value.defaults?.getRequestSignal === "function" && typeof value.defaults?.getAdditionalHeaders === "function" && typeof value.safeGet === "function" && typeof value.safePost === "function"));
    if (clients.size !== 1) throw new Error("无法唯一识别推荐配置客户端");
    signal.throwIfAborted();
    const [client] = clients;
    return { services, client, loader };
  }

  // src/index.js
  var owner = /* @__PURE__ */ Symbol.for("desktop-enhancements.predictions");
  async function activate(api) {
    if (globalThis.__CHATGPT_PREDICTION_HOOK__?.ready) {
      throw new Error("ChatGPTHooks 已接管推荐提示词，请勿重复启用");
    }
    const { services, client, loader } = await resolveServices(api.signal);
    const original = services.cumberbatch;
    if (Object.hasOwn(original, owner) || Function.prototype.toString.call(original.requestUserMessagePrediction).includes("jobs.has(key)")) {
      throw new Error("请先停用旧版「推荐提示词」或重复实例，再启用 CodexHost 增强");
    }
    const adapter = createDesktopService({
      original,
      managers: services.appServerManagers,
      lifecycle: services.appServerLifecycle,
      settings: services.settings,
      textGeneration: services.textGeneration,
      requestConfig: (signal) => client.safeGet("/wham/predictions/config", {
        signal,
        retry: "never",
        expectedErrorStatuses: [401, 403, 404, 429, 503]
      }),
      getPolicy: () => globalThis.__STATSIG__?.firstInstance?.getDynamicConfig("codex-app-cumberbatch-mod-policy")?.value
    });
    Object.defineProperty(adapter.service, owner, { value: true });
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
      if (services.cumberbatch !== original) throw new Error("推荐服务已变更，未覆盖其他适配");
      services.cumberbatch = adapter.service;
      unmountComposer = mountComposer(loader, services);
      unmountAlternatives = mountAlternatives(api, adapter.alternatives);
    } catch (error) {
      dispose();
      throw error;
    }
  }
  define({ activate });
})();
