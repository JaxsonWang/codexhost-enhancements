export function release(resource) {
  resource?.[Symbol.dispose]?.();
}

// 完成或取消后释放原版 RPC Future
export async function rpc(future, signal) {
  let released = false;
  const finish = () => {
    if (released) return;
    released = true;
    release(future);
  };
  signal?.addEventListener('abort', finish, { once: true });
  try {
    signal?.throwIfAborted();
    const value = await future;
    signal?.throwIfAborted();
    return value;
  } finally {
    signal?.removeEventListener('abort', finish);
    finish();
  }
}

// 订阅的 Future 和返回的租约都归当前生命周期，异步返回时可能已被停用
export async function subscribe(future, signal) {
  let lease;
  function close() {
    release(lease);
    release(future);
  }
  if (signal.aborted) {
    close();
    signal.throwIfAborted();
  }
  signal.addEventListener('abort', close, { once: true });
  try {
    lease = await future;
  } catch (error) {
    if (!signal.aborted) {
      signal.removeEventListener('abort', close);
      close();
    }
    throw error;
  }
  if (signal.aborted) {
    release(lease);
    signal.throwIfAborted();
  }
}
