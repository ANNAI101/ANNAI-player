import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import QRCode from 'qrcode';
import { PLATFORMS, platformById, type OnlinePlatformId, type PlatformId } from '../services/platforms';
import {
  checkQr,
  createQr,
  endSession,
  loginByPhone,
  sendSmsCode,
  type AuthAccount,
} from '../services/neteaseAuth';
import { useAccountStore } from '../store/useAccountStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { useNeteaseStore } from '../store/useNeteaseStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { connectWithCookie, endPlatformSession, qqQrCheck, qqQrCreate, spotifyConnect, type QrState as QrPollState } from '../services/platformAuth';
import { setActivePlatform } from '../services/activePlatform';
import { loadSecret } from '../services/platformSessions';
import type { Account } from '../store/useAccountStore';
import { CheckIcon, CloseIcon, ExternalIcon, MusicIcon } from './Icons';

interface ConnectModalProps {
  open: boolean;
  onClose: () => void;
  /** 从「登录失效」提示进来：跳过账号卡，直接出二维码 */
  relogin?: boolean;
}

type QrState = 'loading' | 'waiting' | 'scanned' | 'expired' | 'error';

/** 网易云对手机号登录风控很严（-460 / 400 / 频繁），命中就引导去扫码 */
function hitRiskControl(code?: number, message?: string): boolean {
  if ([400, 460, 380, 502].includes(Number(code))) return true;
  return /风控|风险|频繁|异常|安全验证|too frequent|frequent/i.test(message ?? '');
}

/** 账号与在线平台：左侧平台列表，右侧扫码 / 手机号登录，参照用户给的截图 */
export function ConnectModal({ open, onClose, relogin = false }: ConnectModalProps) {
  const reduceMotion = useReducedMotion();
  const account = useAccountStore((s) => s.account);
  const accounts = useAccountStore((s) => s.accounts);
  const sessionValid = useNeteaseStore((s) => s.sessionValid);

  const [platform, setPlatform] = useState<PlatformId>(() => {
    // 开发环境：?plat=qq 之类可以直接定位到某个平台，方便截图核对
    if (!import.meta.env.DEV) return 'netease';
    const raw = new URLSearchParams(window.location.search).get('plat');
    return (PLATFORMS.find((item) => item.id === raw)?.id ?? 'netease') as PlatformId;
  });
  const [method, setMethod] = useState<'qr' | 'phone'>('qr');
  // 会话过期时，直接在账号卡上点一下就能换成扫码，不用先退出登录
  const [forceQr, setForceQr] = useState(false);
  const needQr = relogin || forceQr || sessionValid === false;
  const sessionExpired = sessionValid === false;

  const [qrImg, setQrImg] = useState('');
  const [qrState, setQrState] = useState<QrState>('loading');
  const [qrNote, setQrNote] = useState('');

  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 手机号登录被风控拦下时的提示：直接切回扫码，别让人反复试 */
  const [riskTip, setRiskTip] = useState<string | null>(null);

  const bailToQr = (message?: string) => {
    setRiskTip(
      message
        ? `手机号登录被网易云风控拦截（${message}），已切到扫码登录，扫一下更稳。`
        : '手机号登录被网易云风控拦截，已切到扫码登录，扫一下更稳。',
    );
    setError(null);
    setMethod('qr');
    setForceQr(true);
  };

  const keyRef = useRef('');
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const stopPoll = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const [done, setDone] = useState<{ nickname: string; uid?: string; avatar?: string } | null>(null);

  const finish = useCallback((data: AuthAccount) => {
    const saved = useAccountStore.getState().login({
      platform: 'netease',
      nickname: data.nickname,
      uid: data.uid,
      avatar: data.avatar,
    });
    // 不再直接关窗：先给一个「登录成功」的过渡页，让同步结果自己长出来
    setDone({ nickname: saved.nickname, uid: saved.uid, avatar: saved.avatar });
    void useNeteaseStore.getState().reload();
  }, []);

  const poll = useCallback(async () => {
    const key = keyRef.current;
    if (!key) return;
    try {
      const result = await checkQr(key);
      if (result.code === 800) {
        stopPoll();
        setQrState('expired');
      } else if (result.code === 410) {
        stopPoll();
        setQrState('error');
        setQrNote('登录会话过期了，点一下刷新');
      } else if (result.code === 801) {
        setQrState((prev) => (prev === 'scanned' ? prev : 'waiting'));
      } else if (result.code === 802) {
        setQrState('scanned');
      } else if (result.code === 803) {
        stopPoll();
        if (result.account) finish(result.account);
        else {
          setQrState('error');
          setQrNote('登录成功但没取到账号资料，点一下重试');
        }
      }
    } catch {
      // 网络抖一下就继续等，不打断扫码
    }
  }, [finish, stopPoll]);

  const startQr = useCallback(async () => {
    stopPoll();
    setQrState('loading');
    setQrImg('');
    setQrNote('');
    try {
      const data = await createQr();
      keyRef.current = data.key;
      const img = await QRCode.toDataURL(data.qrurl, {
        width: 360,
        margin: 1,
        color: { dark: '#221d16', light: '#ffffff' },
      });
      setQrImg(img);
      setQrState('waiting');
      timerRef.current = window.setInterval(() => {
        void poll();
      }, 2000);
    } catch (err) {
      setQrState('error');
      setQrNote(err instanceof Error ? err.message : '二维码生成失败');
    }
  }, [poll, stopPoll]);

  startRef.current = () => {
    void startQr();
  };

  useEffect(() => {
    if (!open || (account && !needQr) || method !== 'qr') return;
    startRef.current();
    return () => stopPoll();
  }, [open, account, needQr, method, stopPoll]);

  useEffect(() => {
    if (open) return;
    stopPoll();
    keyRef.current = '';
    setQrImg('');
    setQrState('loading');
    setQrNote('');
    setPhone('');
    setCode('');
    setCountdown(0);
    setBusy(false);
    setError(null);
    setMethod('qr');
    setForceQr(false);
    setRiskTip(null);
    setDone(null);
  }, [open, stopPoll]);

  // 成功后不硬等用户点：几秒后自动收起，想多看两眼就点遮罩留住
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => {
      setDone(null);
      onClose();
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [done, onClose]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = window.setTimeout(() => setCountdown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown]);

  const meta = platformById(platform);

  if (done) {
    return (
      <AnimatePresence>
        {open ? (
          <motion.div
            className="fixed inset-0 z-[70] grid place-items-center px-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <div className="absolute inset-0 bg-black/35" aria-hidden="true" />
            <motion.div
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            >
              <LoginSuccess
                account={done}
                onEnter={() => {
                  setDone(null);
                  onClose();
                }}
              />
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    );
  }

  const sendCode = async () => {
    if (!/^1\d{10}$/.test(phone)) {
      setError('手机号是 11 位数字');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await sendSmsCode(phone);
      if (result.code === 200) {
        setCountdown(60);
        usePlayerStore.getState().pushNotice('验证码已发送，注意查收短信');
      } else if (hitRiskControl(result.code, result.message)) {
        bailToQr(result.message);
      } else if (result.code === 410) {
        bailToQr('登录会话已过期');
      } else {
        setError(smsError(result.code, result.message));
      }
    } catch (err) {
      if (hitRiskControl(undefined, err instanceof Error ? err.message : '')) {
        bailToQr(err instanceof Error ? err.message : undefined);
      } else {
        setError(err instanceof Error ? err.message : '验证码发送失败');
      }
    } finally {
      setBusy(false);
    }
  };

  const submitPhone = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!/^1\d{10}$/.test(phone)) {
      setError('手机号是 11 位数字');
      return;
    }
    if (!/^\d{4,6}$/.test(code)) {
      setError('验证码是 4–6 位数字');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await loginByPhone(phone, code);
      if (result.code === 200 && result.account) {
        finish(result.account);
      } else if (hitRiskControl(result.code, result.message)) {
        bailToQr(result.message);
      } else if (result.code === 410) {
        bailToQr('登录会话已过期');
      } else {
        setError(loginError(result.code, result.message));
      }
    } catch (err) {
      if (hitRiskControl(undefined, err instanceof Error ? err.message : '')) {
        bailToQr(err instanceof Error ? err.message : undefined);
      } else {
        setError(err instanceof Error ? err.message : '登录失败');
      }
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await endSession();
    useAccountStore.getState().logout();
    usePlayerStore.getState().pushNotice('已退出登录');
    onClose();
  };

  const qrHint =
    qrState === 'loading'
      ? '正在生成二维码…'
      : qrState === 'scanned'
        ? '已扫码，在手机上点一下确认'
        : qrState === 'expired'
          ? '二维码过期了，点一下刷新'
          : qrState === 'error'
            ? qrNote
            : '打开网易云音乐 App 扫一扫';

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-[70] flex items-center justify-center px-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <div className="absolute inset-0 bg-black/35" onClick={onClose} aria-hidden="true" />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="登录与在线平台"
            className="lg lg--float relative z-[71] flex max-h-[86vh] w-[min(94vw,780px)] overflow-hidden rounded-[24px] shadow-[0_50px_120px_-50px_rgba(30,24,16,0.6)]"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 12 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          >
        {/* 平台列表 */}
        <aside className="flex w-[170px] shrink-0 flex-col border-r border-black/[0.06] bg-[#efeae1]/80 py-5 sm:w-[206px]">
          <p className="px-4 text-[10px] font-medium tracking-[0.26em] text-ink-faint">平台</p>
          <div className="mt-3 flex flex-col gap-1 px-2">
            {PLATFORMS.map((item) => {
              const active = item.id === platform;
              const connected = Boolean(accounts[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.ready}
                  onClick={() => {
                    setPlatform(item.id);
                    setError(null);
                  }}
                  className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                    active
                      ? 'bg-white shadow-[0_10px_24px_-20px_rgba(0,0,0,0.6)]'
                      : item.ready
                        ? 'hover:bg-white/70'
                        : 'cursor-not-allowed opacity-45'
                  }`}
                >
                  <span
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold"
                    style={{ background: item.color, color: item.ink ?? '#fff' }}
                  >
                    {item.mark}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium text-ink">{item.name}</span>
                    <span
                      className={`block text-[10px] ${connected ? 'text-emerald-600' : 'text-ink-faint'}`}
                    >
                      {connected
                        ? account?.platform === item.id
                          ? '使用中'
                          : '已登录'
                        : item.ready
                          ? item.auth === 'cookie' && item.note
                            ? item.note
                            : '未登录'
                          : item.note}
                    </span>
                  </span>
                  {connected && account ? (
                    <span className="grid h-[22px] w-[22px] shrink-0 place-items-center overflow-hidden rounded-full bg-[#e6e0d4] text-[9px] font-semibold text-ink-soft ring-1 ring-black/5">
                      {account.avatar ? (
                        <img src={account.avatar} alt="" className="h-full w-full object-cover" />
                      ) : (
                        account.nickname.slice(0, 1)
                      )}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <p className="mt-auto px-4 pt-4 text-[9.5px] leading-relaxed text-ink-faint">
            网易云扫码、QQ 与酷狗粘 Cookie、Spotify 走官方授权。Spotify 只给歌单与封面，播放会跳过去。
          </p>
        </aside>

        {/* 右侧 */}
        <section className="thin-scroll flex min-w-0 flex-1 flex-col overflow-y-auto bg-white px-6 py-5 sm:px-8">
          <header className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span
                className="grid h-5 w-5 place-items-center rounded-full text-[9px] font-semibold text-white"
                style={{ background: meta.color }}
              >
                {meta.mark}
              </span>
              <h2 className="text-[14px] font-semibold text-ink">
                {platform !== 'netease'
                  ? accounts[platform]
                    ? `${meta.name}账号`
                    : `连接 ${meta.name}`
                  : needQr
                    ? '重新登录网易云'
                    : account
                      ? '网易云账号'
                      : '登录到 网易云'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="grid h-7 w-7 place-items-center rounded-full text-ink-faint transition hover:bg-black/[0.05] hover:text-ink"
            >
              <CloseIcon width={14} height={14} />
            </button>
          </header>

          {platform !== 'netease' ? (
            <OtherPlatformPanel
              platform={platform}
              account={accounts[platform] ?? null}
              inUse={account?.platform === platform}
              onClose={onClose}
            />
          ) : account && !needQr ? (
            <div className="flex flex-1 flex-col justify-center py-6">
              <div className="flex items-center gap-5">
                <div className="relative h-[92px] w-[92px] shrink-0 rounded-[26px] bg-white p-1.5 shadow-[0_18px_36px_-26px_rgba(0,0,0,0.55)] ring-1 ring-black/[0.05]">
                  <div className="grid h-full w-full place-items-center overflow-hidden rounded-[20px] bg-[#ece7df]">
                    {account.avatar ? (
                      <img src={account.avatar} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-[30px] font-semibold text-ink-soft">
                        {account.nickname.slice(0, 1)}
                      </span>
                    )}
                  </div>
                  <span className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full bg-[#e60026] text-[12px] font-semibold text-white ring-2 ring-white">
                    云
                  </span>
                </div>

                <div className="min-w-0">
                  <p className="truncate text-[21px] font-semibold leading-tight text-ink">
                    {account.nickname}
                  </p>
                  <p className="mt-1 text-[11.5px] text-ink-soft">
                    网易云 · {account.uid ? `ID: ${account.uid}` : '已登录'}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-ink-faint">
                    登录于 {new Date(account.at).toLocaleString('zh-CN', { hour12: false })}
                  </p>
                </div>
              </div>

              {sessionExpired ? (
                <div className="mt-5 rounded-2xl bg-[#fff4e8] px-4 py-3 ring-1 ring-[#f2d0a8]/70">
                  <p className="text-[11.5px] leading-relaxed text-[#8a4a13]">
                    登录状态已失效，会员音源现在只会给 30 秒试听。点下面直接扫码，不用先退出登录。
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setForceQr(true);
                      setMethod('qr');
                    }}
                    className="mt-2.5 rounded-full bg-[#e8760f] px-4 py-2 text-[11.5px] font-semibold text-white transition hover:bg-[#d3690a]"
                  >
                    重新扫码登录
                  </button>
                </div>
              ) : null}

              <div className="mt-8 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="rounded-full bg-black/[0.06] px-4 py-2 text-[11.5px] font-medium text-ink-soft transition hover:bg-black/[0.09] hover:text-ink"
                >
                  退出登录
                </button>
                <a
                  href="https://music.163.com"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-[11.5px] text-ink-faint transition hover:text-ink"
                >
                  打开网易云网页版
                  <ExternalIcon width={12} height={12} />
                </a>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col pt-4">
              {relogin || sessionExpired ? (
                <p className="mb-3 rounded-xl bg-[#fff3e8] px-3 py-2 text-[10.5px] leading-relaxed text-[#9a5b1f]">
                  旧的登录态已经失效，扫码成功后会用新会话替换，歌单和封面会自动重新同步。
                </p>
              ) : null}
              {riskTip ? (
                <p className="mb-3 rounded-xl bg-[#fdecec] px-3 py-2 text-[10.5px] leading-relaxed text-[#a03030]">
                  {riskTip}
                </p>
              ) : null}
              <div className="flex self-start rounded-full bg-black/[0.05] p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMethod('qr');
                    setError(null);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[11.5px] transition ${
                    method === 'qr' ? 'bg-white font-medium text-ink shadow-sm' : 'text-ink-faint'
                  }`}
                >
                  扫码登录
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMethod('phone');
                    setError(null);
                    setRiskTip(null);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[11.5px] transition ${
                    method === 'phone' ? 'bg-white font-medium text-ink shadow-sm' : 'text-ink-faint'
                  }`}
                >
                  手机号登录
                </button>
              </div>

              {method === 'qr' ? (
                <div className="flex flex-1 flex-col items-center pt-6">
                  <div className="relative grid h-[172px] w-[172px] place-items-center rounded-2xl bg-white p-2.5 shadow-[0_20px_44px_-34px_rgba(0,0,0,0.55)] ring-1 ring-black/[0.06]">
                    {qrImg ? (
                      <img src={qrImg} alt="网易云登录二维码" className="h-full w-full" />
                    ) : (
                      <span className="text-[11px] text-ink-faint">
                        {qrState === 'error' ? '二维码没出来' : '生成中…'}
                      </span>
                    )}
                    {qrState === 'expired' || qrState === 'error' ? (
                      <button
                        type="button"
                        onClick={() => {
                          startRef.current();
                        }}
                        className="absolute inset-0 grid place-items-center rounded-2xl bg-white/90 text-[12px] font-medium text-ink"
                      >
                        <span className="rounded-full bg-ink px-4 py-2 text-[11.5px] text-white">
                          刷新二维码
                        </span>
                      </button>
                    ) : null}
                    {qrState === 'scanned' ? (
                      <span className="absolute inset-0 grid place-items-center rounded-2xl bg-white/85">
                        <span className="flex flex-col items-center gap-1.5">
                          <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-500 text-white">
                            <CheckIcon width={18} height={18} />
                          </span>
                          <span className="text-[11px] text-ink-soft">在手机上确认</span>
                        </span>
                      </span>
                    ) : null}
                  </div>

                  <p
                    className={`mt-3.5 text-[11.5px] ${
                      qrState === 'error' ? 'text-rose-500' : 'text-ink-soft'
                    }`}
                  >
                    {qrHint}
                  </p>
                  <p className="mt-1 text-[10.5px] text-ink-faint">
                    网易云音乐 App → 右上角「扫一扫」
                  </p>
                </div>
              ) : (
                <form onSubmit={(event) => void submitPhone(event)} className="flex flex-1 flex-col pt-5">
                  <p className="mb-3 rounded-xl bg-[#fff8ee] px-3 py-2 text-[10.5px] leading-relaxed text-[#8a5a1f]">
                    手机号登录容易被网易云风控拦（-460 / 短信超限），失败会自动切回扫码登录。
                  </p>
                  <label className="block">
                    <span className="mb-1 block text-[10.5px] text-ink-faint">手机号</span>
                    <div className="flex items-center gap-2 rounded-xl border border-black/[0.08] bg-[#fbfaf7] px-3 transition focus-within:border-black/20">
                      <span className="text-[11.5px] text-ink-faint">+86</span>
                      <input
                        value={phone}
                        onChange={(event) => setPhone(event.target.value.replace(/[^\d]/g, '').slice(0, 11))}
                        inputMode="numeric"
                        autoComplete="tel"
                        placeholder="11 位手机号"
                        className="numeric min-w-0 flex-1 bg-transparent py-2 text-[12.5px] text-ink outline-none"
                      />
                    </div>
                  </label>

                  <label className="mt-3 block">
                    <span className="mb-1 block text-[10.5px] text-ink-faint">验证码</span>
                    <div className="flex gap-2">
                      <input
                        value={code}
                        onChange={(event) => setCode(event.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="短信验证码"
                        className="numeric min-w-0 flex-1 rounded-xl border border-black/[0.08] bg-[#fbfaf7] px-3 py-2 text-[12.5px] text-ink outline-none transition focus:border-black/20"
                      />
                      <button
                        type="button"
                        onClick={() => void sendCode()}
                        disabled={countdown > 0 || busy}
                        className="numeric shrink-0 rounded-xl bg-black/[0.06] px-3 text-[11px] text-ink-soft transition hover:bg-black/[0.09] disabled:opacity-50"
                      >
                        {countdown > 0 ? `${countdown}s 后重发` : '获取验证码'}
                      </button>
                    </div>
                  </label>

                  {error ? <p className="mt-3 text-[11px] text-rose-500">{error}</p> : null}

                  <p className="mt-3 text-[10.5px] leading-relaxed text-ink-faint">
                    验证码由网易云发送。登录只用来读取昵称和头像，曲库收藏仍保存在本机。
                  </p>

                  <button
                    type="submit"
                    disabled={busy || !phone || !code}
                    className="mt-auto rounded-full bg-ink py-2.5 text-[12.5px] font-medium text-white transition hover:opacity-90 disabled:opacity-40"
                  >
                    {busy ? '处理中…' : '登录'}
                  </button>
                </form>
              )}
            </div>
          )}
        </section>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function LoginSuccess({
  account,
  onEnter,
}: {
  account: { nickname: string; uid?: string; avatar?: string };
  onEnter: () => void;
}) {
  const playlists = useNeteaseStore((s) => s.playlists);
  const playlistStatus = useNeteaseStore((s) => s.playlistStatus);
  const favorites = useLibraryStore((s) => s.favorites.length);
  const syncing = playlistStatus === 'loading';

  return (
    <div className="done-card relative z-[71] w-[min(92vw,400px)] overflow-hidden rounded-[28px] px-7 pb-5 pt-9 text-center shadow-[0_50px_120px_-50px_rgba(30,24,16,0.65)]">
      <div className="relative mx-auto h-[102px] w-[102px]">
        <span className="done-ring" aria-hidden="true" />
        <span className="done-ring done-ring--late" aria-hidden="true" />
        <div className="relative h-full w-full rounded-[30px] bg-white p-1.5 shadow-[0_22px_44px_-28px_rgba(0,0,0,0.55)] ring-1 ring-black/[0.06]">
          <div className="grid h-full w-full place-items-center overflow-hidden rounded-[24px] bg-[#ece7df]">
            {account.avatar ? (
              <img src={account.avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="text-[32px] font-semibold text-ink-soft">
                {account.nickname.slice(0, 1)}
              </span>
            )}
          </div>
        </div>
        <span className="done-check">
          <CheckIcon width={16} height={16} />
        </span>
      </div>

      <p className="mt-4 text-[19px] font-semibold tracking-tight text-ink">登录成功</p>
      <p className="mt-1 truncate text-[12px] text-ink-soft">
        {account.nickname}，欢迎回来
      </p>
      <p className="mt-0.5 text-[10.5px] text-ink-faint">
        网易云{account.uid ? ` · ID ${account.uid}` : ''}
      </p>

      <div className="mt-5 grid grid-cols-2 gap-2.5">
        <div className="done-stat">
          <p className="numeric text-[18px] font-semibold leading-none text-ink">
            {playlists.length || '—'}
          </p>
          <p className="mt-1 text-[10px] text-ink-faint">个歌单</p>
        </div>
        <div className="done-stat">
          <p className="numeric text-[18px] font-semibold leading-none text-ink">
            {favorites || '—'}
          </p>
          <p className="mt-1 text-[10px] text-ink-faint">首收藏</p>
        </div>
      </div>

      <p className="mt-3.5 flex items-center justify-center gap-1.5 text-[10.5px] text-ink-faint">
        {syncing ? (
          <>
            <span className="done-dot" aria-hidden="true" />
            正在同步歌单与高清封面…
          </>
        ) : playlists.length ? (
          <>
            <CheckIcon width={11} height={11} />
            歌单与封面已同步完成
          </>
        ) : (
          '稍后可在曲库点刷新重新同步'
        )}
      </p>

      <button
        type="button"
        onClick={onEnter}
        className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-full bg-ink py-2.5 text-[12.5px] font-medium text-white transition hover:opacity-90"
      >
        <MusicIcon width={13} height={13} />
        开始听歌
      </button>

      <div className="done-timer" aria-hidden="true" />
    </div>
  );
}

// 平台面板里的扫码状态（比网易云多一个「已登录成功」）
type QrPanelState = 'loading' | 'waiting' | 'scanned' | 'expired' | 'denied' | 'error' | 'success';

// DEV 下可用 ?m=qr / ?m=cookie 直接打开对应方式，方便截图
const initialMethod = (platform: OnlinePlatformId): 'qr' | 'cookie' => {
  if (import.meta.env.DEV) {
    const m = new URLSearchParams(window.location.search).get('m');
    if (m === 'qr' || m === 'cookie') return m;
  }
  return platform === 'spotify' ? 'cookie' : 'qr';
};

/** QQ / 酷狗 / Spotify 的连接面板：粘 Cookie 或走官方授权 */
function OtherPlatformPanel({
  platform,
  account,
  inUse,
  onClose,
}: {
  platform: PlatformId;
  account: Account | null;
  inUse: boolean;
  onClose: () => void;
}) {
  const meta = platformById(platform);
  // 这个面板只会在已接入的平台里打开，ytmusic 直接走上面的未接入提示
  const online = platform as OnlinePlatformId;
  const [method, setMethod] = useState<'qr' | 'cookie'>(() => initialMethod(online));
  const [cookie, setCookie] = useState('');
  const [clientId, setClientId] = useState(() => loadSecret('spotify'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrImg, setQrImg] = useState('');
  const [qrSid, setQrSid] = useState('');
  const [qrState, setQrState] = useState<QrPanelState>('loading');
  const [qrNote, setQrNote] = useState('');
  const notice = usePlayerStore((s) => s.pushNotice);

  useEffect(() => {
    setError(null);
    setCookie('');
    setClientId(loadSecret('spotify'));
    setMethod(initialMethod(online));
    setQrImg('');
    setQrSid('');
    setQrState('loading');
    setQrNote('');
  }, [platform]);

  const afterConnect = (nickname: string, uid?: string, avatar?: string) => {
    useAccountStore.getState().login({ platform, nickname, uid, avatar });
    setActivePlatform(online);
    useNeteaseStore.getState().reset(online);
    notice(`${meta.name} 已连接，正在同步歌单`);
    onClose();
  };

  /** 取 QQ 二维码；点一下二维码也能重取 */
  const refreshQr = useCallback(async () => {
    setQrState('loading');
    setQrNote('');
    setQrImg('');
    setQrSid('');
    try {
      const payload = await qqQrCreate();
      setQrSid(payload.sid);
      setQrImg(payload.qrImg);
      setQrState('waiting');
    } catch (err) {
      setQrState('error');
      setQrNote(err instanceof Error ? err.message : '二维码没出来');
    }
  }, []);

  useEffect(() => {
    if (method !== 'qr' || platform !== 'qq') return;
    void refreshQr();
  }, [method, platform, refreshQr]);

  // 扫码状态轮询：1.6s 一次，扫上了/取消了就停
  useEffect(() => {
    if (method !== 'qr' || platform !== 'qq' || !qrSid) return;
    let alive = true;
    const timer = window.setInterval(() => {
      void qqQrCheck(qrSid)
        .then((result) => {
          if (!alive) return;
          if (result.state === 'waiting') return;
          if (result.state === 'scanned') {
            setQrState('scanned');
            return;
          }
          if (result.state === 'expired' || result.state === 'denied') {
            setQrState(result.state);
            setQrNote(result.message || '');
            return;
          }
          if (result.state === 'success' && result.account) {
            setQrState('success');
            afterConnect(result.account.nickname, result.account.uid, result.account.avatar);
          }
        })
        .catch(() => {
          /* 单次网络抖动不打断轮询 */
        });
    }, 1600);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [method, platform, qrSid]);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      if (platform === 'spotify') {
        const result = await spotifyConnect(clientId);
        afterConnect(result.account.nickname, result.account.uid, result.account.avatar);
      } else if (platform === 'qq' || platform === 'kugou') {
        const result = await connectWithCookie(platform, cookie);
        afterConnect(result.account.nickname, result.account.uid, result.account.avatar);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接失败');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await endPlatformSession(online);
      useAccountStore.getState().logout();
      notice(`${meta.name} 已退出`);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const switchTo = () => {
    useAccountStore.getState().activate(platform);
    setActivePlatform(online);
    useNeteaseStore.getState().reset(online);
    notice(`已切到 ${meta.name}`);
    onClose();
  };

  if (!meta.ready) {
    return (
      <div className="flex flex-1 items-center justify-center py-10 text-[12px] text-ink-faint">
        {meta.name} 还没有接入
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col pt-4">
      {account ? (
        <div className="flex items-center gap-4 rounded-2xl bg-black/[0.03] px-4 py-3.5">
          <span
            className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full text-[14px] font-semibold"
            style={{ background: meta.color, color: meta.ink ?? '#fff' }}
          >
            {account.avatar ? (
              <img src={account.avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              account.nickname.slice(0, 1)
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-ink">{account.nickname}</p>
            <p className="mt-0.5 text-[10.5px] text-ink-faint">
              {meta.name}
              {account.uid ? ` · ID ${account.uid}` : ''}
              {inUse ? ' · 正在使用' : ''}
            </p>
          </div>
          {inUse ? (
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-medium text-emerald-600">
              使用中
            </span>
          ) : (
            <button
              type="button"
              onClick={switchTo}
              className="rounded-full bg-ink px-3 py-1.5 text-[11px] font-medium text-white transition hover:opacity-90"
            >
              切到这个平台
            </button>
          )}
        </div>
      ) : null}

      {error ? (
        <p className="mt-3 rounded-xl bg-[#fdecec] px-3 py-2 text-[10.5px] leading-relaxed text-[#a03030]">
          {error}
        </p>
      ) : null}

      {platform === 'spotify' ? (
        <div className="mt-4 flex flex-1 flex-col">
          <p className="text-[11.5px] leading-relaxed text-ink-soft">
            Spotify 只开放元数据接口：歌单、搜索、封面都能读，音频文件拿不到，播放时会把这首歌转到
            Spotify 官方页面。
          </p>
          <ol className="mt-3 space-y-1.5 text-[11px] leading-relaxed text-ink-faint">
            <li>1. 在 developer.spotify.com/dashboard 建一个 App</li>
            <li>
              2. Redirect URI 填 <span className="text-ink-soft">{location.origin}/api/spotify/callback</span>
            </li>
            <li>3. Client ID 贴到下面点授权，弹窗里登录一次即可</li>
          </ol>
          <label className="mt-4 block text-[10px] font-medium tracking-[0.18em] text-ink-faint">
            CLIENT ID
          </label>
          <input
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
            placeholder="32 位 Client ID"
            spellCheck={false}
            className="mt-1.5 w-full rounded-xl bg-white px-3 py-2 text-[12px] text-ink shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)] outline-none transition focus:shadow-[inset_0_0_0_1px_rgba(0,0,0,0.28)]"
          />
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || !clientId.trim()}
              onClick={() => void connect()}
              className="rounded-full bg-ink px-4 py-2 text-[11.5px] font-medium text-white transition hover:opacity-90 disabled:opacity-45"
            >
              {busy ? '正在授权…' : account ? '重新授权' : '授权登录'}
            </button>
            {account ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void remove()}
                className="rounded-full bg-black/[0.06] px-4 py-2 text-[11.5px] font-medium text-ink-soft transition hover:bg-black/[0.09] hover:text-ink"
              >
                断开
              </button>
            ) : null}
            <a
              href={meta.site}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full px-2 py-2 text-[11px] text-ink-faint transition hover:text-ink"
            >
              打开 Spotify
              <ExternalIcon width={11} height={11} />
            </a>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col">
          {/* 登录方式切换：扫码 / 粘 Cookie */}
          {(platform === 'qq' || platform === 'kugou') ? (
            <div className="flex self-start rounded-full bg-black/[0.05] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setMethod('qr');
                  setError(null);
                }}
                className={`rounded-full px-3.5 py-1.5 text-[11.5px] transition ${
                  method === 'qr' ? 'bg-white font-medium text-ink shadow-sm' : 'text-ink-faint'
                }`}
              >
                扫码登录
              </button>
              <button
                type="button"
                onClick={() => {
                  setMethod('cookie');
                  setError(null);
                }}
                className={`rounded-full px-3.5 py-1.5 text-[11.5px] transition ${
                  method === 'cookie' ? 'bg-white font-medium text-ink shadow-sm' : 'text-ink-faint'
                }`}
              >
                粘贴 Cookie
              </button>
            </div>
          ) : null}

          {method === 'qr' && platform === 'qq' ? (
            <div className="flex flex-1 flex-col pt-5">
              <div className="flex items-start gap-5">
                <button
                  type="button"
                  onClick={() => void refreshQr()}
                  title="点一下重新取二维码"
                  className="relative grid h-[168px] w-[168px] shrink-0 place-items-center rounded-2xl bg-white p-2 shadow-[0_20px_44px_-34px_rgba(0,0,0,0.55)] ring-1 ring-black/[0.06]"
                >
                  {qrImg ? (
                    <img src={qrImg} alt="QQ 音乐登录二维码" className="h-full w-full" />
                  ) : (
                    <span className="text-[11px] text-ink-faint">
                      {qrState === 'error' ? '二维码没出来' : '生成中…'}
                    </span>
                  )}
                  {qrState === 'scanned' ? (
                    <span className="absolute inset-0 grid place-items-center rounded-2xl bg-white/88 text-[11px] font-medium text-emerald-600">
                      已扫码，去手机上确认
                    </span>
                  ) : null}
                  {qrState === 'expired' || qrState === 'denied' || qrState === 'error' ? (
                    <span className="absolute inset-0 grid place-items-center rounded-2xl bg-white/88 text-center text-[11px] leading-relaxed text-ink-soft">
                      {qrState === 'error' ? '没取到二维码' : qrState === 'denied' ? '登录被取消' : '二维码过期了'}
                      <br />
                      点一下刷新
                    </span>
                  ) : null}
                </button>
                <div className="min-w-0 flex-1 pt-3">
                  <p className="text-[13px] font-semibold text-ink">打开手机 QQ 扫一扫</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
                    用 QQ 扫左图并确认登录，这里会自动接着 QQ 音乐的登录态，不用再复制 Cookie。
                  </p>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
                    {qrState === 'scanned'
                      ? '已扫码，在手机上点确认'
                      : qrState === 'waiting'
                        ? '二维码有效，等你的手机确认…'
                        : qrNote || '二维码 2 分钟内有效'}
                  </p>
                  {account ? null : (
                    <p className="mt-2 text-[10px] leading-relaxed text-ink-faint">
                      扫不了码？切到「粘贴 Cookie」，效果一样。
                    </p>
                  )}
                </div>
              </div>
              {account ? (
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove()}
                    className="rounded-full bg-black/[0.06] px-4 py-2 text-[11.5px] font-medium text-ink-soft transition hover:bg-black/[0.09] hover:text-ink"
                  >
                    退出登录
                  </button>
                </div>
              ) : null}
            </div>
          ) : method === 'qr' ? (
            <div className="flex flex-1 flex-col pt-5">
              <div className="flex items-start gap-5">
                <div className="relative grid h-[168px] w-[168px] shrink-0 place-items-center rounded-2xl bg-white ring-1 ring-black/[0.06]">
                  <span className="absolute inset-2 rounded-xl border border-dashed border-black/15" />
                  <div className="flex flex-col items-center gap-1.5 text-center">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-[#4B8AF0]/12 text-[15px] font-semibold text-[#4B8AF0]">
                      K
                    </span>
                    <span className="text-[11px] font-medium text-ink-soft">暂不支持扫码</span>
                    <span className="text-[9.5px] leading-relaxed text-ink-faint">需要客户端签名</span>
                  </div>
                </div>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="text-[13px] font-semibold text-ink">酷狗先走「网页登录 → 粘 Cookie」</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-ink-soft">
                    酷狗的二维码接口要客户端 wasm 签名，本地代理拿不到，所以这一步做不成扫码。效果和扫码一样：在网页版登录一次，把 Cookie 粘进来，之后由代理带着这份登录态去请求。
                  </p>
                  <div className="mt-3 flex flex-col items-start gap-2">
                    <button
                      type="button"
                      onClick={() => setMethod('cookie')}
                      className="rounded-full bg-ink px-4 py-2 text-[11.5px] font-medium text-white transition hover:opacity-90"
                    >
                      去粘 Cookie（两步搞定）
                    </button>
                    <a
                      href={meta.site}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-1 text-[11px] text-ink-faint transition hover:text-ink"
                    >
                      先打开酷狗网页登录
                      <ExternalIcon width={11} height={11} />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col">
              <p className="pt-4 text-[11.5px] leading-relaxed text-ink-soft">{meta.playback}</p>
              <ol className="mt-3 space-y-1.5 text-[11px] leading-relaxed text-ink-faint">
                <li>
                  1. 在浏览器打开{' '}
                  <a href={meta.site} target="_blank" rel="noreferrer" className="text-ink-soft underline">
                    {meta.site?.replace('https://', '')}
                  </a>{' '}
                  并登录
                </li>
                <li>2. F12 → Network → 随便点一个请求 → 复制整行 Cookie</li>
                <li>3. 粘到下面点连接（Cookie 只存在本机 localStorage）</li>
              </ol>
              <textarea
                value={cookie}
                onChange={(event) => setCookie(event.target.value)}
                placeholder={platform === 'qq' ? 'uin=o123456; qm_keyst=…' : 'userid=…; token=…; kg_mid=…'}
                spellCheck={false}
                rows={4}
                className="mt-3 w-full resize-none rounded-xl bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-ink shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)] outline-none transition focus:shadow-[inset_0_0_0_1px_rgba(0,0,0,0.28)]"
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy || !cookie.trim()}
                  onClick={() => void connect()}
                  className="rounded-full bg-ink px-4 py-2 text-[11.5px] font-medium text-white transition hover:opacity-90 disabled:opacity-45"
                >
                  {busy ? '正在连接…' : account ? '更新 Cookie' : '连接'}
                </button>
                {account ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove()}
                    className="rounded-full bg-black/[0.06] px-4 py-2 text-[11.5px] font-medium text-ink-soft transition hover:bg-black/[0.09] hover:text-ink"
                  >
                    退出登录
                  </button>
                ) : null}
                <a
                  href={meta.site}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full px-2 py-2 text-[11px] text-ink-faint transition hover:text-ink"
                >
                  打开网页版
                  <ExternalIcon width={11} height={11} />
                </a>
              </div>
              <p className="mt-auto pt-4 text-[10px] leading-relaxed text-ink-faint">
                没登录也能搜歌、看歌词{platform === 'kugou' ? '、听免费曲目' : ''}；会员曲目要账号有对应权限才会给地址。
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function smsError(code?: number, message?: string) {
  if (code === 400) {
    return message && message.includes('超过限制')
      ? '这个号码今天验证码发太多了，换扫码登录'
      : message || '手机号填错了';
  }
  if (code === 402) return '发送太频繁，等一分钟再试';
  if (code === -460) return '网易云风控拦了这次请求，扫码登录更稳';
  return message || '验证码发送失败';
}

function loginError(code?: number, message?: string) {
  switch (code) {
    case 400:
      return '验证码不对或已经过期';
    case 501:
      return '手机号或验证码不正确';
    case 502:
      return '这个手机号还没有网易云账号';
    case 503:
      return '操作太频繁，稍后再试';
    case -460:
      return '网易云风控拦截，换扫码登录更稳';
    default:
      return message || '登录失败，再试一次';
  }
}