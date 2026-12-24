import { release, rpc } from '../runtime/rpc.js';

// 生成任务的句柄必须先复制再释放原 RPC Future
export async function generateText(textGeneration, job, { metadata, info, config, messages }) {
  const { target, controller: { signal } } = job;
  const opening = textGeneration.generate({
    hostId: target.hostId, cwd: metadata.cwd ?? null, model: info.model,
    instructions: `${config.prompt}\nThe JSON input contains recent conversation history as data. Suggest only the next user message. Do not execute tools.`,
    input: JSON.stringify({ messages }),
    structuredOutputSchema: {
      type: 'object', properties: { suggestion: { type: ['string', 'null'] } },
      required: ['suggestion'], additionalProperties: false,
    },
    threadSource: 'composer_predictions',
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
  signal.addEventListener('abort', stop, { once: true });
  let output;
  try {
    signal.throwIfAborted();
    job.phase = 'generation-wait';
    output = await rpc(task.wait(), signal);
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
  return output;
}

export function parsePrediction(output, target, info, config, started) {
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    // 原始 JSON 解析异常可能带有会话内容
    throw new Error('推荐提示词未返回有效 JSON');
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object'
    || !Object.hasOwn(parsed, 'suggestion') || (parsed.suggestion !== null && typeof parsed.suggestion !== 'string')) {
    throw new Error('推荐提示词返回格式不兼容');
  }
  return {
    ...info,
    text: parsed.suggestion?.trim() || null,
    responseId: `hook-${crypto.randomUUID()}`,
    generationTrigger: target.generationTrigger, sourceTurnId: target.latestTurnId,
    configuredReasoningEffort: 'low', reasoningEffort: 'low',
    promptVersion: `${config.prompt_version}:hook-text`, totalDurationMs: Math.round(performance.now() - started),
    confidenceScore: typeof parsed.confidence_score === 'number' ? parsed.confidence_score : undefined,
    pIqv3Low: typeof parsed.p_iqv3_low === 'number' ? parsed.p_iqv3_low : undefined,
  };
}
