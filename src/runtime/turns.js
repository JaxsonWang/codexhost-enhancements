export const maxTurns = 64;

export function turnKey({ hostId, threadId, latestTurnId }) {
  return JSON.stringify([hostId, threadId, latestTurnId]);
}

export function matchesThread(target, hostId, threadId) {
  return (hostId == null || target.hostId === hostId)
    && (threadId == null || target.threadId === threadId);
}
