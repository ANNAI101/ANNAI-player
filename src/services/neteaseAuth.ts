export interface AuthAccount {
  uid: string;
  nickname: string;
  avatar?: string;
}

export interface QrSession {
  sid: string;
  key: string;
  qrurl: string;
}

export interface AuthResult {
  code: number;
  message?: string;
  account?: AuthAccount;
}

const BASE = '/api/netease';
const SID_KEY = 'annai.netease.sid';

let sid: string | null = localStorage.getItem(SID_KEY);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { ...init, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new Error('本地登录代理没有响应，确认 npm run dev 还开着');
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!data || typeof data !== 'object') throw new Error('登录接口返回异常');
  return data as T;
}

function rememberSession(value: string) {
  sid = value;
  localStorage.setItem(SID_KEY, value);
}

/** 代理那边会话过期（410）时清掉本地 sid，下次请求会重新开一个干净会话 */
function forgetSession() {
  sid = null;
  localStorage.removeItem(SID_KEY);
}

export function currentSession(): string | null {
  return sid;
}

/** 手机号流程也需要一个会话来保存 Cookie */
async function ensureSession(): Promise<string> {
  if (sid) return sid;
  const data = await request<{ sid: string }>('/session/new', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!data.sid) throw new Error('建会话失败');
  rememberSession(data.sid);
  return data.sid;
}

export async function createQr(): Promise<QrSession> {
  const existing = sid ? `?sid=${encodeURIComponent(sid)}` : '';
  const data = await request<QrSession & { message?: string }>(`/qr/new${existing}`);
  if (!data.sid || !data.key || !data.qrurl) throw new Error(data.message || '取二维码失败');
  rememberSession(data.sid);
  return data;
}

export async function checkQr(key: string): Promise<AuthResult> {
  const session = await ensureSession();
  return request<AuthResult>(`/qr/check?sid=${encodeURIComponent(session)}&key=${encodeURIComponent(key)}`);
}

/** 会话过期就自动换一个新会话重试一次，避免手机号登录卡在「会话已过期」 */
async function withFreshSession<T extends { code?: number }>(run: (session: string) => Promise<T>): Promise<T> {
  const first = await run(await ensureSession());
  if (first.code !== 410) return first;
  forgetSession();
  return run(await ensureSession());
}

export async function sendSmsCode(phone: string): Promise<AuthResult> {
  return withFreshSession((session) =>
    request<AuthResult>('/sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sid: session, phone }),
    }),
  );
}

export async function loginByPhone(phone: string, captcha: string): Promise<AuthResult> {
  return withFreshSession((session) =>
    request<AuthResult>('/login/cellphone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sid: session, phone, captcha }),
    }),
  );
}

/** 本地代理里还留着这个会话的登录 Cookie 吗（dev 重启后会失效） */
export async function checkSession(): Promise<boolean> {
  const current = sid;
  try {
    const data = await request<{ loggedIn?: boolean; sid?: string }>(
      `/session/check?sid=${encodeURIComponent(current ?? '')}`,
    );
    // 代理可能在别的 sid 上还留着登录态（多标签 / 换过二维码），跟着切过去
    if (data.loggedIn && data.sid && data.sid !== current) rememberSession(data.sid);
    return Boolean(data.loggedIn);
  } catch {
    return false;
  }
}

export async function endSession(): Promise<void> {
  const session = sid;
  sid = null;
  localStorage.removeItem(SID_KEY);
  if (!session) return;
  try {
    await request('/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sid: session }),
    });
  } catch {
    // 退出登录失败不影响本地状态
  }
}