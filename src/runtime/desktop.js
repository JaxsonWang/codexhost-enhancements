import { createAlternatives } from '../alternatives/service.js';
import { createPredictions } from '../predictions/service.js';
import { createHosts } from './hosts.js';
import { createModeration } from './moderation.js';

export function createDesktopService({ managers, lifecycle, getPolicy, ...options }) {
  const moderation = createModeration(getPolicy);
  const hosts = createHosts({
    managers, lifecycle,
    onNotification(hostId, { method, params }) {
      switch (method) {
        case 'turn/started':
          clear(hostId, params.threadId);
          break;
        case 'account/updated':
          clear();
          moderation.clear();
          break;
        case 'turn/moderationMetadata':
          moderation.record(hostId, params);
          break;
      }
    },
    onCompleted: (hostId, event) => alternatives.completed(hostId, event),
    onClosed(hostId) {
      clear(hostId);
      moderation.clear(hostId);
    },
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
