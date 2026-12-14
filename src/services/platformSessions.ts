import type { OnlinePlatformId } from './platforms';

/** 网易云沿用旧 key，其余平台各存一份，互不影响 */
const SID_KEY: Record<OnlinePlatformId, string> = {
  netease: 'annai.netease.sid',
  qq: 'annai.qq.sid',
  kugou: 'annai.kugou.sid',
  spotify: 'annai.spotify.sid',
};

const COOKIE_KEY: Record<OnlinePlatformId, string> = {
  netease: 'annai.netease.cookie',
  qq: 'annai.qq.cookie',
  kugou: 'annai.kugou.cookie',
  spotify: 'annai.spotify.client',
};

export function loadSid(platform: OnlinePlatformId): string {
  try {
    return localStorage.getItem(SID_KEY[platform]) || '';
  } catch {
    return '';
  }
}

export function saveSid(platform: OnlinePlatformId, sid: string) {
  try {
    localStorage.setItem(SID_KEY[platform], sid);
  } catch {
    /* ignore */
  }
}

export function clearSid(platform: OnlinePlatformId) {
  try {
    localStorage.removeItem(SID_KEY[platform]);
  } catch {
    /* ignore */
  }
}

export function loadSecret(platform: OnlinePlatformId): string {
  try {
    return localStorage.getItem(COOKIE_KEY[platform]) || '';
  } catch {
    return '';
  }
}

export function saveSecret(platform: OnlinePlatformId, value: string) {
  try {
    localStorage.setItem(COOKIE_KEY[platform], value);
  } catch {
    /* ignore */
  }
}

export function clearSecret(platform: OnlinePlatformId) {
  try {
    localStorage.removeItem(COOKIE_KEY[platform]);
  } catch {
    /* ignore */
  }
}
