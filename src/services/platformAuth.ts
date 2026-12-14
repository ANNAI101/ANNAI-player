import { loadSid, saveSid, clearSid, loadSecret, saveSecret, clearSecret } from './platformSessions';
import type { OnlinePlatformId } from './platforms';

export interface PlatformAccount {
  uid?: string;
  nickname: string;
  avatar?: string;
}

const base = (platform: OnlinePlatformId) => `/api/${platform}`;

async function requestJson<T>(
  platform: OnlinePlatformId,
  path: string,
  options: { method?: 'GET' | 'POST'; params?: Record<string, string | number | undefined>; body?: unknown } = {},
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(options.params || {})) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const qs = search.toString();
  let res: Response;
  try {
    res = await fetch(base(platform) + path + (qs ? `?${qs}` : ''), {
      method: options.method || 'GET',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error('本地代理没有响应，确认 npm run dev 还开着');
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!data || typeof data !== 'object') throw new Error('接口返回异常');
  return data as T;
}

/** 会话是否仍然可用（每个平台一次探测；网易云用老的 /session/check） */
export async function checkSession(platform: OnlinePlatformId): Promise<boolean> {
  const sid = loadSid(platform);
  if (!sid) return false;
  try {
    if (platform === 'netease') {
      const data = await requestJson<{ code: number; loggedIn?: boolean }>('netease', '/session/check', {
        params: { sid },
      });
      return data.code === 200 && Boolean(data.loggedIn);
    }
    const data = await requestJson<{ code: number }>(platform, '/session', { params: { sid } });
    return data.code === 200;
  } catch {
    return false;
  }
}

export async function sessionAccount(platform: OnlinePlatformId): Promise<PlatformAccount | null> {
  const sid = loadSid(platform);
  if (!sid) return null;
  try {
    const data = await requestJson<{ code: number; account?: PlatformAccount }>(platform, '/session', {
      params: { sid },
    });
    return data.code === 200 ? data.account || null : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------ QQ 扫码登录 */

export interface QrPayload {
  sid: string;
  qrImg: string;
  ttl: number;
}

/** QQ 音乐扫码：取二维码（base64 PNG） */
export async function qqQrCreate(): Promise<QrPayload> {
  const data = await requestJson<{ code: number; sid?: string; qrImg?: string; ttl?: number; message?: string }>(
    'qq',
    '/qr/new',
  );
  if (data.code !== 200 || !data.sid || !data.qrImg) throw new Error(data.message || '取二维码失败');
  return { sid: data.sid, qrImg: data.qrImg, ttl: data.ttl || 120 };
}

export type QrState = 'waiting' | 'scanned' | 'expired' | 'denied' | 'success';

export interface QrCheckResult {
  state: QrState;
  sid?: string;
  account?: PlatformAccount;
  message?: string;
}

/** QQ 音乐扫码：轮询状态，success 时带回登录态 sid */
export async function qqQrCheck(sid: string): Promise<QrCheckResult> {
  const data = await requestJson<{ code: number; state?: QrState; sid?: string; account?: PlatformAccount; message?: string }>(
    'qq',
    '/qr/check',
    { params: { sid } },
  );
  if (data.state === 'success' && data.sid) {
    saveSid('qq', data.sid);
  }
  return { state: data.state || 'expired', sid: data.sid, account: data.account, message: data.message };
}

/** QQ / 酷狗：粘贴网页版 Cookie 建立会话 */
export async function connectWithCookie(
  platform: 'qq' | 'kugou',
  cookie: string,
): Promise<{ sid: string; account: PlatformAccount }> {
  const trimmed = cookie.trim();
  if (trimmed.length < 8) throw new Error('Cookie 太短了，请从网页版完整复制');
  const sid = loadSid(platform) || `${platform}-${Date.now().toString(36)}`;
  const data = await requestJson<{ code: number; sid?: string; account?: PlatformAccount; message?: string }>(
    platform,
    '/cookie',
    { method: 'POST', body: { sid, cookie: trimmed } },
  );
  if (data.code !== 200) throw new Error(data.message || 'Cookie 登录失败');
  const finalSid = data.sid || sid;
  saveSid(platform, finalSid);
  saveSecret(platform, trimmed);
  return {
    sid: finalSid,
    account: data.account || { nickname: platform === 'qq' ? 'QQ 音乐账号' : '酷狗账号' },
  };
}

/** 冷启动时把存过的 Cookie 重新贴给本地代理（代理重启后内存会话会丢） */
export async function restoreSessions(): Promise<void> {
  for (const platform of ['qq', 'kugou'] as const) {
    const cookie = loadSecret(platform);
    if (!cookie) continue;
    try {
      await connectWithCookie(platform, cookie);
    } catch {
      /* 失效就等用户重新登录，不阻塞启动 */
    }
  }
}

export async function endPlatformSession(platform: OnlinePlatformId): Promise<void> {
  try {
    await requestJson(platform, '/logout', { method: 'POST', params: { sid: loadSid(platform) } });
  } catch {
    /* 没这个接口也无所谓，本地清干净就行 */
  }
  clearSid(platform);
  if (platform !== 'spotify') clearSecret(platform);
}

/* ---------------------------------------------------------------- Spotify */

export async function spotifyConfig(): Promise<{ clientId: string; redirectUri: string; ready: boolean }> {
  const data = await requestJson<{ clientId?: string; redirectUri?: string; ready?: boolean }>('spotify', '/config');
  return { clientId: data.clientId || '', redirectUri: data.redirectUri || '', ready: Boolean(data.ready) };
}

function randomVerifier(): string {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ('0' + b.toString(16)).slice(-2)).join('').slice(0, 64);
}

async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Spotify：PKCE 授权（弹窗完成后自动回到播放器） */
export async function spotifyConnect(clientIdInput?: string): Promise<{ sid: string; account: PlatformAccount }> {
  const config = await spotifyConfig();
  const clientId = (clientIdInput || config.clientId || loadSecret('spotify')).trim();
  if (!clientId) throw new Error('先填 Spotify Client ID（在 developer.spotify.com 建一个 App）');
  const redirectUri = config.redirectUri || `${location.origin}/api/spotify/callback`;
  const verifier = randomVerifier();
  const challenge = await challengeOf(verifier);
  const state = randomVerifier().slice(0, 16);

  const authorize = new URL('https://accounts.spotify.com/authorize');
  authorize.searchParams.set('client_id', clientId);
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('redirect_uri', redirectUri);
  authorize.searchParams.set('scope', 'user-read-private user-read-email playlist-read-private playlist-read-collaborative user-library-read');
  authorize.searchParams.set('state', state);
  authorize.searchParams.set('code_challenge_method', 'S256');
  authorize.searchParams.set('code_challenge', challenge);

  const popup = window.open(
    authorize.toString(),
    'annai-spotify-auth',
    'width=520,height=680,menubar=no,toolbar=no',
  );
  if (!popup) throw new Error('授权窗口被拦截了，允许弹窗后再试一次');

  const code = await new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('授权超时，请重新点一次连接'));
    }, 240000);
    function onMessage(event: MessageEvent) {
      const payload = event.data;
      if (!payload || payload.source !== 'annai-spotify') return;
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      if (payload.error) reject(new Error(`Spotify 授权失败：${payload.error}`));
      else if (payload.code) resolve(String(payload.code));
      else reject(new Error('没有拿到授权码'));
    }
    window.addEventListener('message', onMessage);
  });

  const sid = loadSid('spotify') || `sp-${Date.now().toString(36)}`;
  const data = await requestJson<{ code: number; sid?: string; account?: PlatformAccount; message?: string }>(
    'spotify',
    '/token',
    { method: 'POST', body: { sid, code, verifier, redirectUri, clientId } },
  );
  if (data.code !== 200) throw new Error(data.message || 'Spotify 换取 token 失败');
  const finalSid = data.sid || sid;
  saveSid('spotify', finalSid);
  saveSecret('spotify', clientId);
  return { sid: finalSid, account: data.account || { nickname: 'Spotify 用户' } };
}
