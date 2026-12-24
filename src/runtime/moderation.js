import { maxTurns, turnKey } from './turns.js';

export function createModeration(getPolicy) {
  const moderation = new Map();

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
      for (const phase of ['prompt', 'generation']) {
        const labels = phase === 'prompt' ? policy.ubl : policy.abl;
        for (const output of Object.values(metadata?.[phase] ?? {})) {
          for (const group of output.outputs ?? []) {
            for (const result of group.results ?? []) {
              if (result.labels?.some(label => labels?.includes(label))) return true;
              if (phase === 'prompt' && Object.entries(policy.st ?? {}).some(([name, threshold]) =>
                typeof result._modapi_scores?.[name] === 'number' && result._modapi_scores[name] >= threshold)) return true;
            }
          }
        }
      }
    }
    return false;
  }

  return { record, clear, isSuppressed };
}
