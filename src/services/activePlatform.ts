import { ONLINE_PLATFORM_IDS, type OnlinePlatformId } from './platforms';

const KEY = 'annai.platform.v1';

function read(): OnlinePlatformId {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw && (ONLINE_PLATFORM_IDS as string[]).includes(raw)) return raw as OnlinePlatformId;
  } catch {
    /* 隐私模式下 localStorage 可能不可用 */
  }
  return 'netease';
}

let current: OnlinePlatformId = read();
const listeners = new Set<(id: OnlinePlatformId) => void>();

/** 当前正在用的在线平台（决定歌单/搜索/播放走哪个接口） */
export function activePlatform(): OnlinePlatformId {
  return current;
}

export function setActivePlatform(id: OnlinePlatformId) {
  if (current === id) return;
  current = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* ignore */
  }
  for (const listener of listeners) listener(id);
}

export function subscribeActivePlatform(cb: (id: OnlinePlatformId) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
