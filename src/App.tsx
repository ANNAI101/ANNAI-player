import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { motion } from 'framer-motion';
import type { Track } from './types';
import { DEFAULT_PALETTE } from './utils/color';
import { findActiveLine, parseLrc } from './parser/lrc';
import { audioController } from './audio/controller';
import { useLibraryStore } from './store/useLibraryStore';
import { useAccountStore } from './store/useAccountStore';
import { usePlayerStore } from './store/usePlayerStore';
import { useNeteaseStore, songToTrack } from './store/useNeteaseStore';
import { fetchPlaylist } from './services/neteaseApi';
import type { RemoteSong } from './services/neteaseApi';
import { isOnlineSource, platformById } from './services/platforms';
import { restoreSessions } from './services/platformAuth';
import { activePlatform, setActivePlatform } from './services/activePlatform';
import { matchCombo, QUALITY_LABEL, useSettingsStore, type AudioQuality } from './store/useSettingsStore';
import { needsResolve, resolveTrackMedia } from './services/trackMedia';
import { HeroStage } from './components/HeroStage';
import { HomeFeed } from './components/HomeFeed';
import { LyricPanel } from './components/LyricPanel';
import { LyricsStage } from './components/LyricsStage';
import { NavRail } from './components/NavRail';
import { PlayerBar } from './components/PlayerBar';
import { QueuePanel } from './components/QueuePanel';
import { ConnectModal } from './components/ConnectModal';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { SettingsPanel } from './components/SettingsPanel';
import { ImmersiveDock, ImmersivePanel } from './components/ImmersivePanel';
import { ImmersiveEffects } from './components/ImmersiveEffects';
import { RecitalDock } from './components/RecitalStage';
import { FeaturedStage } from './components/FeaturedStage';
import { Toasts } from './components/Toasts';
import { SheetOverlay } from './components/Overlays';
import { CoverZoom, type CoverRect, type ZoomPhase } from './components/CoverZoom';
import { LiziStage } from './components/LiziStage';
import { LIZI_BASE, LIZI_STAGES } from './liziStages';
import { StartupIntro } from './components/StartupIntro';
import { ArrowLeftIcon, ExpandIcon, SettingsIcon, MusicIcon, FullscreenIcon, FullscreenExitIcon } from './components/Icons';
import { enterFullscreen, exitFullscreen, isFullscreen, onFullscreenChange } from './services/fullscreen';
import {
  applyDesktopPrefs,
  onDesktopState,
  toggleDesktopFullscreen,
} from './services/desktopShell';
import { buildTokens, themeStyle } from './services/themes';

type Sheet = 'none' | 'library' | 'queue';

export default function App() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [buffering, setBuffering] = useState(false);
  const [playError, setPlayError] = useState<string | null>(null);
  const [introReplay, setIntroReplay] = useState(0);

  const [collection, setCollection] = useState('all');
  const [sheet, setSheet] = useState<Sheet>('none');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectRelogin, setConnectRelogin] = useState(false);
  // 精选页：从左栏「精选」按钮进来，代替中间的「正在播放 + 歌词」区
  const [featuredPage, setFeaturedPage] = useState(false);
  // 全屏（放大）只手动开：默认不进，点右上角放大键 / 按 F 才进
  const [immersive, setImmersive] = useState(false);
  const [effectsOpen, setEffectsOpen] = useState(false);
  /* 封面放大/缩回过渡：矩形锚点 + 方向。null 表示当前无过渡动画 */
  const [coverZoomFrom, setCoverZoomFrom] = useState<CoverRect | null>(null);
  const [zoomPhase, setZoomPhase] = useState<ZoomPhase | null>(null);
  /* 歌词舞台的可见性：放大铺开前 / 缩回前先隐藏，避免动画过程中露出残留 */
  const [stageHidden, setStageHidden] = useState(false);
  /* 刚进全屏的 400ms 内拒绝退出请求：同一个点击残留 / 脚本事件不会把刚打开的全屏秒关掉 */
  const immersiveAt = useRef(0);

  /** 放大过半时先让歌词舞台淡入，与封面的淡出叠成一次交叉过渡 */
  const revealStage = useCallback(() => setStageHidden(false), []);

  /** CoverZoom 动画结束回调：按方向收尾 */
  const handleZoomDone = useCallback((phase: ZoomPhase) => {
    if (phase === 'in') {
      // 封面已铺开并淡出，舞台此时已经淡入完成
      setStageHidden(false);
      setZoomPhase(null);
    } else {
      // 封面已缩回原位，真正卸载全屏视图
      setImmersive(false);
      setCoverZoomFrom(null);
      setZoomPhase(null);
      setStageHidden(false);
    }
  }, []);

  /** 进入全屏：有矩形则播放大过渡，否则直接进 */
  const enterImmersive = useCallback((rect?: CoverRect) => {
    immersiveAt.current = Date.now();
    setEffectsOpen(false);
    if (rect) {
      setCoverZoomFrom(rect);
      setStageHidden(true);
      setZoomPhase('in');
    } else {
      setStageHidden(false);
      setZoomPhase(null);
    }
    setImmersive(true);
  }, []);

  /** 退出全屏：有矩形锚点则播缩回过渡，否则短淡出后关闭 */
  const exitImmersive = useCallback(() => {
    if (Date.now() - immersiveAt.current < 400) return;
    setEffectsOpen(false);
    if (coverZoomFrom) {
      setStageHidden(true);
      setZoomPhase('out');
    } else {
      // 键盘 / 按钮进入没有封面锚点：舞台简单淡出，短暂延时后关闭
      setStageHidden(true);
      window.setTimeout(() => {
        setImmersive(false);
        setStageHidden(false);
      }, 240);
    }
  }, [coverZoomFrom]);

  /** 点击封面：带矩形进入（触发放大过渡） */
  const toggleImmersive = useCallback((rect?: CoverRect) => {
    if (immersive) {
      // 已在全屏内再触发（如点击）按退出处理
      exitImmersive();
      return;
    }
    enterImmersive(rect);
  }, [immersive, enterImmersive, exitImmersive]);
  /* 快捷键监听只注册一次（[]），用 ref 拿到最新的切换函数，避免闭包读到旧状态 */
  const immersiveCtlRef = useRef({ toggle: toggleImmersive, exit: exitImmersive, effectsOpen });
  immersiveCtlRef.current = { toggle: toggleImmersive, exit: exitImmersive, effectsOpen };
  // 左侧「我的音乐」栏可以收起来，让主区铺满（记住上次的选择）
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return localStorage.getItem('annai.ui.sidebar') !== 'closed';
    } catch {
      return true;
    }
  });
  // 收起 / 展开过程中挂上轻量渲染开关，动画结束后撤掉，保证 60fps
  const [sidebarAnim, setSidebarAnim] = useState(false);
  const sidebarTimer = useRef<number | null>(null);
  const toggleSidebar = (next: boolean) => {
    setSidebarOpen(next);
    setSidebarAnim(true);
    if (sidebarTimer.current) window.clearTimeout(sidebarTimer.current);
    sidebarTimer.current = window.setTimeout(() => setSidebarAnim(false), 520);
    try {
      localStorage.setItem('annai.ui.sidebar', next ? 'open' : 'closed');
    } catch {
      /* 隐身模式下写不了就算了 */
    }
  };

  useEffect(() => () => {
    if (sidebarTimer.current) window.clearTimeout(sidebarTimer.current);
  }, []);
  const trialNotified = useRef(new Set<string>());

  /* ---------------- 真·全屏 ---------------- */

  // 整页铺满显示器：浏览器里等于 F11，Electron 桌面壳里窗口本身切全屏
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    setFullscreen(isFullscreen());
    // F11 / Esc / 系统手势切换全屏时同步图标状态
    const offBrowser = onFullscreenChange(setFullscreen);
    // 桌面壳里标题栏最大化、系统手势切全屏也要同步
    const offDesktop = onDesktopState((state) =>
      setFullscreen(state.isFullScreen || state.isMaximized || Boolean(state.isExpanded)),
    );
    return () => {
      offBrowser();
      offDesktop();
    };
  }, []);

  const toggleFull = useCallback(() => {
    void (async () => {
      // 桌面壳：按设置里的全屏样式切（无边框全屏 / 有边框最大化）
      const style = useSettingsStore.getState().fullscreenStyle;
      const desktop = await toggleDesktopFullscreen(style);
      if (desktop !== null) {
        setFullscreen(desktop);
        return;
      }
      if (isFullscreen()) {
        await exitFullscreen();
        return;
      }
      const ok = await enterFullscreen();
      if (!ok && !isFullscreen()) {
        usePlayerStore.getState().pushNotice('这个环境不允许自动全屏，可以按 F11 手动切一下');
      }
    })();
  }, []);

  const settings = useSettingsStore();

  // 桌面壳：把窗口偏好同步给主进程（全屏方式 / 置顶 / 记忆尺寸）
  useEffect(() => {
    void applyDesktopPrefs({
      fullscreenStyle: settings.fullscreenStyle,
      alwaysOnTop: settings.alwaysOnTop,
      rememberWindow: settings.rememberWindow,
    });
  }, [settings.fullscreenStyle, settings.alwaysOnTop, settings.rememberWindow]);

  const tracks = useLibraryStore((s) => s.tracks);
  const favorites = useLibraryStore((s) => s.favorites);
  const playlists = useLibraryStore((s) => s.playlists);
  const account = useAccountStore((s) => s.account);
  const onlinePlaylists = useNeteaseStore((s) => s.playlists);

  const queue = usePlayerStore((s) => s.queue);
  const index = usePlayerStore((s) => s.index);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const position = usePlayerStore((s) => s.position);
  const duration = usePlayerStore((s) => s.duration);
  const srcUrl = usePlayerStore((s) => s.srcUrl);
  const resolving = usePlayerStore((s) => s.resolving);
  const playToken = usePlayerStore((s) => s.playToken);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const repeat = usePlayerStore((s) => s.repeat);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const lyricPreset = usePlayerStore((s) => s.lyricPreset);

  const wordByWord = usePlayerStore((s) => s.wordByWord);
  const lyricOffset = usePlayerStore((s) => s.lyricOffset);

  const currentId = queue[index];
  const current = useMemo(() => tracks.find((t) => t.id === currentId) ?? null, [tracks, currentId]);
  const palette = current?.palette ?? DEFAULT_PALETTE;

  const parsed = useMemo(() => (current?.lrcText ? parseLrc(current.lrcText) : null), [current?.lrcText]);
  /** 无歌词时也保持同一个数组引用，避免全屏舞台跟着播放进度反复重渲染 */
  const lyricLines = useMemo(() => parsed?.lines ?? [], [parsed]);

  // 歌词时间 = 播放时间 + 用户偏移 + LRC 自带 offset（正值 = 歌词提前）
  const lyricTime = position + lyricOffset + (parsed?.offsetMs ?? 0) / 1000;
  const activeIndex = parsed ? findActiveLine(parsed.lines, lyricTime) : -1;

  /** 全屏固定为 LIZI 粒子舞台（唯一歌词样式），由 iframe 自带歌词与背景 */
  const liziMode = lyricPreset === 'lizi';

  /* 空闲时预热当前舞台文件：第一次进全屏就不用从零下载/读盘，
     只预取一个文件，不创建 iframe，也不额外占用 GPU。 */
  useEffect(() => {
    if (!liziMode || immersive) return;
    const stage = LIZI_STAGES.find((item) => item.id === settings.liziStageId) ?? LIZI_STAGES[0];
    let link: HTMLLinkElement | null = null;
    const timer = window.setTimeout(() => {
      link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = LIZI_BASE + stage.file;
      link.dataset.annaiStagePrefetch = stage.id;
      document.head.appendChild(link);
    }, 900);
    return () => {
      window.clearTimeout(timer);
      link?.remove();
    };
  }, [liziMode, immersive, settings.liziStageId]);

  /* ---------------- 歌单同步 ---------------- */

  const accountUid = account?.uid ?? '';

  useEffect(() => {
    // 切换账号/平台：在线歌单状态整块作废，热启动时把存过的 Cookie 重新交给本地代理
    void restoreSessions();
  }, []);

  useEffect(() => {
    const platform = isOnlineSource(account?.platform) ? account.platform : 'netease';
    setActivePlatform(platform);
    useNeteaseStore.getState().reset(platform);
    // 酷狗没登录也能拉推荐歌单；其余平台要有账号再同步
    if (accountUid || platform === 'kugou') void useNeteaseStore.getState().load(accountUid || undefined);
  }, [account?.platform, accountUid]);

  // 仅开发环境：?panel=settings 直接打开设置，方便用窄屏截图核对手机布局（生产构建会被剔除）
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('panel') === 'settings') setSettingsOpen(true);
    // ?panel=connect&plat=qq 直接打开平台连接弹窗，方便截图核对
    if (params.get('panel') === 'connect') setConnectOpen(true);
    const sec = params.get('sec');
    if (sec) {
      window.setTimeout(() => {
        const dialog = document.querySelector('[role="dialog"][aria-label="设置"]');
        const target = [...(dialog?.querySelectorAll<HTMLElement>('aside button') ?? [])].find(
          (item) => item.textContent?.trim() === sec,
        );
        target?.click();
      }, 900);
    }
  }, []);

  /* ---------------- 在线曲目：自动补地址与歌词 ---------------- */

  useEffect(() => {
    if (!current || !needsResolve(current)) return;

    const id = current.id;
    usePlayerStore.getState().setResolving(true);

    // 注意：解析成功会写回资料库（url/resolvedAt 变化），本 effect 的清理函数会先跑一次，
    // 所以这里不能再用 alive 标记做守卫，否则 reloadCurrent 永远被跳过、表现为「点了没声」。
    void resolveTrackMedia(id)
      .then(() => {
        const s = usePlayerStore.getState();
        if (s.queue[s.index] !== id) return;
        s.reloadCurrent();
      })
      .catch((error) => {
        const s = usePlayerStore.getState();
        if (s.queue[s.index] !== id) return;
        const message = error instanceof Error ? error.message : '这首歌暂时播不了';
        s.setResolving(false);
        s.setPlaying(false);
        setBuffering(false);
        setPlayError(message);
        s.pushNotice(message);
      });
  }, [current?.id, current?.url, current?.resolvedAt]);

  const focusSearch = useCallback(() => {
    if (window.innerWidth < 1024) {
      setSheet('library');
      window.setTimeout(() => {
        (document.getElementById('search-input-sheet') ?? document.getElementById('search-input'))?.focus();
      }, 240);
      return;
    }
    document.getElementById('search-input')?.focus();
  }, []);

  /* ---------------- 音频元素 ---------------- */

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    audioController.attach(el);

    const onLoadedMetadata = () => {
      const s = usePlayerStore.getState();
      if (Number.isFinite(el.duration)) s.setDuration(el.duration);

      const track = useLibraryStore
        .getState()
        .tracks.find((t) => t.id === s.queue[s.index]);
      if (
        track &&
        el.duration > 0 &&
        el.duration <= 31 &&
        (track.duration || 0) > 45 &&
        !trialNotified.current.has(track.id)
      ) {
        trialNotified.current.add(track.id);
        s.pushNotice('这首只给到 30 秒试听：需要网易云会员，或登录状态已过期');
      }
    };
    const onEnded = () => usePlayerStore.getState().next(true);
    const onLoadStart = () => {
      setPlayError(null);
      setBuffering(true);
    };
    const onWaiting = () => {
      if (usePlayerStore.getState().isPlaying) setBuffering(true);
    };
    const onReady = () => setBuffering(false);
    const onError = () => {
      const s = usePlayerStore.getState();
      const message = audioController.describeError(el.error?.code);
      s.setPlaying(false);
      setBuffering(false);
      setPlayError(message);
      s.pushNotice(message);
    };

    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('loadstart', onLoadStart);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('stalled', onWaiting);
    el.addEventListener('canplay', onReady);
    el.addEventListener('playing', onReady);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);

    return () => {
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('loadstart', onLoadStart);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('stalled', onWaiting);
      el.removeEventListener('canplay', onReady);
      el.removeEventListener('playing', onReady);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
      audioController.attach(null);
    };
  }, []);

  // 换源
  useEffect(() => {
    setPlayError(null);
    setBuffering(Boolean(srcUrl) && usePlayerStore.getState().isPlaying);
    if (!srcUrl) return;
    audioController.load(srcUrl);
    audioController.seek(0);
  }, [srcUrl, playToken]);

  // 播放 / 暂停（含自动播放策略兜底）
  useEffect(() => {
    if (!srcUrl) return;
    if (!isPlaying) {
      audioController.pause();
      return;
    }
    let alive = true;
    void audioController.play().then((result) => {
      if (!alive) return;
      if (result === 'blocked') {
        usePlayerStore.getState().pushNotice('浏览器阻止了自动播放，点一下播放键即可');
        usePlayerStore.getState().setPlaying(false);
        setBuffering(false);
      } else if (result === 'failed') {
        const message = '音频启动失败，请重新加载';
        usePlayerStore.getState().setPlaying(false);
        usePlayerStore.getState().pushNotice(message);
        setBuffering(false);
        setPlayError(message);
      }
    });
    return () => {
      alive = false;
    };
  }, [isPlaying, srcUrl, playToken]);

  useEffect(() => {
    audioController.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    audioController.setMuted(muted);
  }, [muted]);

  // 播放时刷新进度。普通页面保持 ~15fps；LIZI 全屏舞台自己按 10Hz 读取进度，
  // 这里降到 10fps，少一次整页 React 重渲染，把主线程留给粒子与着色器。
  useEffect(() => {
    if (!isPlaying) return;
    const delay = settings.motion === 'lite' ? 120 : immersive && liziMode ? 100 : 66;
    const timer = window.setInterval(() => {
      const el = audioController.element();
      if (!el) return;
      if (Number.isFinite(el.currentTime)) usePlayerStore.getState().setPosition(el.currentTime);
    }, delay);
    return () => window.clearInterval(timer);
  }, [isPlaying, settings.motion, immersive, liziMode]);

  /* ---------------- 睡眠定时 ---------------- */

  const sleepAt = usePlayerStore((s) => s.sleepAt);

  useEffect(() => {
    if (!sleepAt) return;
    const tick = () => {
      const s = usePlayerStore.getState();
      if (!s.sleepAt) return;
      if (Date.now() < s.sleepAt) return;
      s.setSleepTimer(null);
      s.setPlaying(false);
      audioController.pause();
      s.pushNotice('睡眠定时到点，已暂停播放');
    };
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [sleepAt]);

  /* ---------------- 系统媒体控制 ---------------- */

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const handlers: Array<[MediaSessionAction, (details: MediaSessionActionDetails) => void]> = [
      [
        'play',
        () => {
          if (!useAccountStore.getState().account) {
            setConnectOpen(true);
            return;
          }
          usePlayerStore.getState().setPlaying(true);
        },
      ],
      ['pause', () => usePlayerStore.getState().setPlaying(false)],
      [
        'previoustrack',
        () => {
          if (useAccountStore.getState().account) usePlayerStore.getState().prev();
        },
      ],
      [
        'nexttrack',
        () => {
          if (useAccountStore.getState().account) usePlayerStore.getState().next();
        },
      ],
      [
        'stop',
        () => {
          const s = usePlayerStore.getState();
          s.setPlaying(false);
          s.seek(0);
        },
      ],
      [
        'seekbackward',
        (details) =>
          usePlayerStore.getState().seek(usePlayerStore.getState().position - (details.seekOffset ?? 10)),
      ],
      [
        'seekforward',
        (details) =>
          usePlayerStore.getState().seek(usePlayerStore.getState().position + (details.seekOffset ?? 10)),
      ],
      [
        'seekto',
        (details) => {
          if (typeof details.seekTime === 'number') usePlayerStore.getState().seek(details.seekTime);
        },
      ],
    ];

    for (const [action, handler] of handlers) {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // 某些动作在老内核上不支持，跳过
      }
    }

    return () => {
      for (const [action] of handlers) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          /* 忽略 */
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    if (!current || typeof MediaMetadata === 'undefined') {
      navigator.mediaSession.metadata = null;
      return;
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.title,
      artist: current.artist || '未知歌手',
      album: current.album || '',
      artwork: current.cover ? [{ src: current.cover }] : [],
    });
  }, [current]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = current ? (isPlaying ? 'playing' : 'paused') : 'none';
  }, [isPlaying, current]);

  const lastReportedSecond = useRef(-1);
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const second = Math.floor(position);
    if (second === lastReportedSecond.current) return;
    lastReportedSecond.current = second;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        position: Math.min(position, duration),
        playbackRate: 1,
      });
    } catch {
      // 位置状态只是增强，失败不影响播放
    }
  }, [position, duration]);

  useEffect(() => {
    document.title = current
      ? `${current.title} · ${current.artist} — ANNAI音乐`
      : 'ANNAI音乐 · 在线歌词播放器';
  }, [current]);

  /* ---------------- 快捷键 ---------------- */

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;

      const s = usePlayerStore.getState();
      const cfg = useSettingsStore.getState();
      // 没登录时快捷键也不放行播放
      const loggedIn = Boolean(useAccountStore.getState().account);

      // 自定义键位优先，Ctrl/Alt 组合留给浏览器
      if (!event.metaKey && !event.altKey) {
        if (matchCombo(cfg.keys.toggle, event)) {
          event.preventDefault();
          if (!event.repeat && loggedIn) s.toggle();
          return;
        }
        if (matchCombo(cfg.keys.prev, event)) {
          event.preventDefault();
          if (!event.repeat && loggedIn) s.prev();
          return;
        }
        if (matchCombo(cfg.keys.next, event)) {
          event.preventDefault();
          if (!event.repeat && loggedIn) s.next();
          return;
        }
        if (matchCombo(cfg.keys.back, event)) {
          event.preventDefault();
          s.seek(s.position - cfg.seekStep);
          return;
        }
        if (matchCombo(cfg.keys.forward, event)) {
          event.preventDefault();
          s.seek(s.position + cfg.seekStep);
          return;
        }
        if (matchCombo(cfg.keys.immersive, event)) {
          if (!event.repeat) immersiveCtlRef.current.toggle();
          return;
        }
      }

      // F11：Electron 桌面壳里按设置的全屏样式走（无边框全屏 / 有边框最大化）
      if (event.code === 'F11') {
        event.preventDefault();
        if (event.repeat) return;
        void (async () => {
          const desktop = await toggleDesktopFullscreen(useSettingsStore.getState().fullscreenStyle);
          if (desktop !== null) {
            setFullscreen(desktop);
            return;
          }
          if (isFullscreen()) await exitFullscreen();
          else await enterFullscreen();
        })();
        return;
      }

      switch (event.code) {
        case 'ArrowUp':
          event.preventDefault();
          s.setVolume(Math.min(1, s.volume + cfg.volumeStep / 100));
          break;
        case 'ArrowDown':
          event.preventDefault();
          s.setVolume(Math.max(0, s.volume - cfg.volumeStep / 100));
          break;
        case 'Escape':
          setSheet('none');
          setSettingsOpen(false);
          setConnectOpen(false);
          if (immersiveCtlRef.current.effectsOpen) {
            setEffectsOpen(false);
          } else {
            immersiveCtlRef.current.exit();
          }
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  /* ---------------- 切歌通知 ---------------- */

  const notifiedTrack = useRef('');
  useEffect(() => {
    if (!current || !settings.notifyTrack) return;
    if (notifiedTrack.current === current.id) return;
    notifiedTrack.current = current.id;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try {
      new Notification(current.title, {
        body: `${current.artist} · ${current.album ?? 'ANNAI音乐'}`,
        silent: true,
      });
    } catch {
      // 通知只是锦上添花，失败不影响播放
    }
  }, [current, settings.notifyTrack]);

  /* ---------------- 渲染 ---------------- */

  /* 没连在线平台时，搜索和播放都要先登录 */
  const requireLogin = () => {
    if (account) return true;
    usePlayerStore.getState().pushNotice('请先登录网易云');
    setConnectRelogin(false);
    setConnectOpen(true);
    return false;
  };

  const playTrack = (trackId: string, queueIds: string[]) => {
    if (!requireLogin()) return;
    const list = queueIds.includes(trackId) ? queueIds : [trackId, ...queueIds];
    usePlayerStore.getState().playIds(list, trackId);
  };

  const pickCollection = (id: string) => {
    setFeaturedPage(false);
    setCollection(id);
    if (window.innerWidth < 1024) setSheet('library');
  };

  /* 精选里点一首歌 / 点一个歌单：先落进资料库，再整队列播 */
  const playFeaturedSong = (song: RemoteSong, queueSongs: RemoteSong[]) => {
    if (!requireLogin()) return;
    const list = queueSongs.length ? queueSongs : [song];
    const mapped = list.map((song) => songToTrack(song));
    useLibraryStore.getState().upsertTracks(mapped);
    const target = mapped.find((item) => item.remoteId === song.id);
    if (!target) return;
    playTrack(
      target.id,
      mapped.map((item) => item.id),
    );
  };

  const playFeaturedPlaylist = async (id: string) => {
    if (!requireLogin()) return;
    try {
      const data = await fetchPlaylist(id);
      const mapped = data.tracks.map((song) => songToTrack(song));
      if (!mapped.length) {
        usePlayerStore.getState().pushNotice('这个歌单里没有能播的歌');
        return;
      }
      useLibraryStore.getState().upsertTracks(mapped);
      playTrack(
        mapped[0].id,
        mapped.map((item) => item.id),
      );
      usePlayerStore.getState().pushNotice(`正在播放「${data.playlist.name}」`);
    } catch (error) {
      usePlayerStore
        .getState()
        .pushNotice(error instanceof Error ? error.message : '这个歌单暂时打不开');
    }
  };

  const accent = settings.accentMode === 'custom' ? settings.accentColor : palette.accent;
  const playbackBusy = isPlaying && (resolving || buffering);
  const retryPlayback = () => {
    setPlayError(null);
    setBuffering(false);
    usePlayerStore.getState().retryCurrent();
  };
  const replayIntro = () => {
    if (settings.motion === 'lite') {
      usePlayerStore.getState().pushNotice('请先在「性能与动效」里切换为完整动效');
      return;
    }
    setSettingsOpen(false);
    setIntroReplay((value) => value + 1);
  };

  /* 全屏页右侧信息卡要用到的队列（解析成曲目） */
  const queueTracks = useMemo(() => {
    const list: Track[] = [];
    for (const id of queue) {
      const found = tracks.find((t) => t.id === id);
      if (found) list.push(found);
    }
    return list;
  }, [queue, tracks]);

  const toggleFavoriteCurrent = () => {
    if (!current) return;
    const added = useLibraryStore.getState().toggleFavorite(current.id);
    usePlayerStore.getState().pushNotice(added ? '已收藏' : '已取消收藏');
  };

  const changeQuality = (quality: AudioQuality) => {
    settings.set({ quality });
    usePlayerStore.getState().pushNotice(`音质已切到「${QUALITY_LABEL[quality]}」，正在重新取流`);
    if (isOnlineSource(current?.source)) {
      // 把解析时间清零 → 触发重新取播放地址（带着新的码率）
      useLibraryStore.getState().updateTrack(current.id, { resolvedAt: 0 });
    }
  };

  const addCurrentToPlaylist = (playlistId: string) => {
    if (!current) return;
    const result = useLibraryStore.getState().addToPlaylist(playlistId, current.id);
    usePlayerStore
      .getState()
      .pushNotice(
        result === 'added' ? '已加入歌单' : result === 'duplicate' ? '这首已经在歌单里了' : '歌单不存在',
      );
  };

  const createPlaylistForCurrent = () => {
    if (!current) return;
    const created = useLibraryStore.getState().createPlaylist('我的收藏');
    useLibraryStore.getState().addToPlaylist(created.id, current.id);
    usePlayerStore.getState().pushNotice('已新建歌单「我的收藏」并加入');
  };

  const shellStyle = {
    // 主题色板：整页底色 / 文字 / 面板都从这三颗种子色推出来
    ...themeStyle(buildTokens(settings.themeSeeds)),
    // 壁纸是半透明的，这层底色才是它「透」出来的那片底
    backgroundColor: settings.themeSeeds.veil,
    '--accent': accent,
    '--accent-ink': `color-mix(in srgb, ${accent} 55%, #17140f)`,
    '--lyric-scale': String(settings.lyricScale),
  } as CSSProperties;

  const dock = (
    <PlayerBar
      cover={current?.cover}
      title={current?.title ?? ''}
      artist={current?.artist ?? ''}
      duration={duration || current?.duration || 0}
      position={position}
      isPlaying={isPlaying}
      busy={playbackBusy}
      error={playError}
      onRetry={retryPlayback}
      hasTrack={Boolean(current)}
      volume={volume}
      muted={muted}
      repeat={repeat}
      shuffle={shuffle}
      favorite={current ? favorites.includes(current.id) : false}
      onToggle={() => {
        if (!requireLogin()) return;
        usePlayerStore.getState().toggle();
      }}
      onPrev={() => {
        if (!requireLogin()) return;
        usePlayerStore.getState().prev();
      }}
      onNext={() => {
        if (!requireLogin()) return;
        usePlayerStore.getState().next();
      }}
      onSeek={(v) => usePlayerStore.getState().seek(v)}
      onVolume={(v) => usePlayerStore.getState().setVolume(v)}
      onToggleMute={() => usePlayerStore.getState().toggleMute()}
      onCycleRepeat={() => usePlayerStore.getState().cycleRepeat()}
      onToggleShuffle={() => usePlayerStore.getState().toggleShuffle()}
      onToggleFavorite={() => {
        if (!current) return;
        const added = useLibraryStore.getState().toggleFavorite(current.id);
        usePlayerStore.getState().pushNotice(added ? '已收藏' : '已取消收藏');
      }}
      onOpenSettings={() => setSettingsOpen(true)}
      onOpenQueue={() => setSheet('queue')}
      onOpenLibrary={() => setSheet('library')}
      onOpenLyrics={toggleImmersive}
      compact={settings.compactDock || settings.dense}
      dockInset={immersive ? 'none' : sidebarOpen ? 'open' : 'closed'}
    />
  );

  const overlays = (
    <>
      <SheetOverlay
        open={sheet !== 'none'}
        placement={sheet === 'queue' ? 'right' : 'left'}
        onClose={() => setSheet('none')}
        className={`glass-deep fixed inset-y-2 w-[min(90vw,360px)] overflow-hidden rounded-[26px] shadow-[0_40px_90px_-50px_rgba(30,24,16,0.7)] ${
          sheet === 'library' ? 'left-2' : 'right-2'
        }`}
      >
        {sheet === 'library' ? (
          <HomeFeed
            tracks={tracks}
            favorites={favorites}
            collection={collection}
            onCollection={setCollection}
            currentId={currentId}
            isPlaying={isPlaying}
            onPlay={(trackId, queueIds) => {
              playTrack(trackId, queueIds);
              if (window.innerWidth < 1024) setSheet('none');
            }}
            onClose={() => setSheet('none')}
            inputId="search-input-sheet"
            account={account}
            onConnect={() => setConnectOpen(true)}
            onRelogin={() => {
              setConnectRelogin(true);
              setConnectOpen(true);
            }}
          />
        ) : (
          <QueuePanel onClose={() => setSheet('none')} />
        )}
      </SheetOverlay>

      <SettingsPanel
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onReplayIntro={replayIntro}
        onOpenConnect={() => {
          setSettingsOpen(false);
          setConnectOpen(true);
        }}
      />
      <ConnectModal
        open={connectOpen}
        relogin={connectRelogin}
        onClose={() => {
          setConnectOpen(false);
          setConnectRelogin(false);
        }}
      />
      <Toasts />
      <audio ref={audioRef} preload="metadata" />
    </>
  );

  return (
    <div
      className={`relative h-full overflow-hidden ${settings.motion === 'lite' ? 'motion-lite' : ''}`}
      style={shellStyle}
    >
      {/* LIZI 舞台是不透明的全屏画面，封面模糊背景层纯属浪费 GPU，直接省掉 */}
      {liziMode && immersive ? null : (
        <AmbientBackdrop
          cover={current?.cover}
          palette={palette}
          playing={isPlaying}
          variant={immersive ? 'immersive' : 'stage'}
          strength={settings.wallpaper}
          blur={settings.wallpaperBlur}
          drift={settings.wallpaperDrift}
          sparkles={settings.sparkles}
          tint={settings.themeTint}
        />
      )}

      {immersive ? (
        <div
          className="fixed inset-0"
          style={{
            zIndex: 10,
            opacity: stageHidden ? 0 : 1,
            // 时间压到 240ms：只在封面完全铺满时做一次交叉淡入，避免和缩放动画抢合成层
            transition: 'opacity 240ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'opacity',
          }}
        >
        {liziMode ? (
          <LiziStage
            stageId={settings.liziStageId}
            track={current}
            lines={lyricLines}
            timeOffset={lyricOffset + (parsed?.offsetMs ?? 0) / 1000}
            duration={duration || current?.duration || 0}
            isPlaying={isPlaying}
            accent={accent}
            reduceMotion={settings.motion === 'lite'}
            lite={settings.liziQuality === 'lite'}
          />
        ) : (
          /* 经典兜底： lyricPreset 为 focus 时仍可用，避免极端情况下全屏空白 */
          <div className="relative z-10 flex h-full flex-col">
            <div className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_at_center,rgba(18,16,14,0.52)_0%,rgba(14,12,10,0.72)_78%)]" />
            {parsed && parsed.lines.length ? (
              <div className="flex min-h-0 flex-1 flex-col pb-[118px] sm:pb-[120px]">
                <LyricsStage
                  lines={parsed.lines}
                  activeIndex={activeIndex}
                  timeOffset={lyricOffset + (parsed.offsetMs ?? 0) / 1000}
                  preset="focus"
                  wordByWord={wordByWord}
                  onSeek={(time) =>
                    usePlayerStore.getState().seek(time - lyricOffset - (parsed.offsetMs ?? 0) / 1000)
                  }
                />
              </div>
            ) : (
              <div className="grid flex-1 place-items-center text-[13px] text-ink-faint">
                这首歌还没有歌词
              </div>
            )}
          </div>
        )}
        {/* 左上返回：和参考图一致的圆形返回键 */}
        <button
          type="button"
          onClick={exitImmersive}
          aria-label="退出沉浸模式"
          title="返回（Esc）"
          className={`fixed left-4 top-4 z-30 grid h-10 w-10 place-items-center rounded-full transition ${
            liziMode
              ? 'border border-white/15 bg-black/30 text-white/80 backdrop-blur-md hover:bg-black/40 hover:text-white'
              : 'border border-black/[0.08] bg-white/85 text-ink-soft shadow-[0_12px_30px_-20px_rgba(30,24,16,0.7)] hover:text-ink'
          }`}
        >
          <ArrowLeftIcon width={17} height={17} />
        </button>

        <ImmersiveEffects
          open={effectsOpen}
          onToggle={() => setEffectsOpen((value) => !value)}
          onClose={() => setEffectsOpen(false)}
          track={current}
        />

        {liziMode ? (
          <RecitalDock
            track={current}
            isPlaying={isPlaying}
            hasTrack={Boolean(current)}
            position={position}
            duration={duration || current?.duration || 0}
            shuffle={shuffle}
            repeat={repeat}
            volume={volume}
            muted={muted}
            queueCount={queue.length}
            favorite={current ? favorites.includes(current.id) : false}
            onToggle={() => {
              if (!requireLogin()) return;
              usePlayerStore.getState().toggle();
            }}
            onPrev={() => {
              if (!requireLogin()) return;
              usePlayerStore.getState().prev();
            }}
            onNext={() => {
              if (!requireLogin()) return;
              usePlayerStore.getState().next();
            }}
            onSeek={(v) => usePlayerStore.getState().seek(v)}
            onToggleShuffle={() => usePlayerStore.getState().toggleShuffle()}
            onCycleRepeat={() => usePlayerStore.getState().cycleRepeat()}
            onToggleMute={() => usePlayerStore.getState().toggleMute()}
            onVolume={(value) => usePlayerStore.getState().setVolume(value)}
            onToggleFavorite={toggleFavoriteCurrent}
            onOpenQueue={() => setSheet('queue')}
            onExit={exitImmersive}
            fullscreen={fullscreen}
            onToggleFull={toggleFull}
          />
        ) : (
          <>
        <ImmersivePanel
          track={current}
          lines={parsed?.lines ?? null}
          activeIndex={activeIndex}
          queueTracks={queueTracks}
          queueIndex={index}
          favorite={current ? favorites.includes(current.id) : false}
          isPlaying={isPlaying}
          volume={volume}
          muted={muted}
          repeat={repeat}
          shuffle={shuffle}
          quality={settings.quality}
          playlists={playlists}
          onSeekLyric={(time) =>
            usePlayerStore.getState().seek(time - lyricOffset - (parsed?.offsetMs ?? 0) / 1000)
          }
          onPickQueue={(i) => {
            if (!requireLogin()) return;
            usePlayerStore.getState().playIds(queue, queue[i]);
          }}
          onToggleFavorite={toggleFavoriteCurrent}
          onVolume={(value) => usePlayerStore.getState().setVolume(value)}
          onToggleMute={() => usePlayerStore.getState().toggleMute()}
          onCycleRepeat={() => usePlayerStore.getState().cycleRepeat()}
          onToggleShuffle={() => usePlayerStore.getState().toggleShuffle()}
          onQuality={changeQuality}
          onAddToPlaylist={addCurrentToPlaylist}
          onCreatePlaylist={createPlaylistForCurrent}
          onOpenSettings={() => setSettingsOpen(true)}
          onExit={exitImmersive}
        />

        <ImmersiveDock
          title={current?.title ?? ''}
          isPlaying={isPlaying}
          hasTrack={Boolean(current)}
          position={position}
          duration={duration || current?.duration || 0}
          shuffle={shuffle}
          queueCount={queue.length}
          onToggle={() => {
            if (!requireLogin()) return;
            usePlayerStore.getState().toggle();
          }}
          onPrev={() => {
            if (!requireLogin()) return;
            usePlayerStore.getState().prev();
          }}
          onNext={() => {
            if (!requireLogin()) return;
            usePlayerStore.getState().next();
          }}
          onSeek={(v) => usePlayerStore.getState().seek(v)}
          onToggleShuffle={() => usePlayerStore.getState().toggleShuffle()}
          onOpenQueue={() => setSheet('queue')}
          fullscreen={fullscreen}
          onToggleFull={toggleFull}
        />
          </>
        )}

        </div>
      ) : (
      <div className={`relative z-10 flex h-full min-h-0 gap-0 ${sidebarAnim ? 'sb-anim' : ''}`}>
        <aside
          className={`relative hidden shrink-0 overflow-hidden border-r lg:block ${
            sidebarOpen
              ? 'w-[344px] border-white/60 bg-white/55'
              : 'w-0 border-white/0 bg-white/0'
          } transition-[width,background-color,border-color] duration-[440ms] ease-[cubic-bezier(0.22,1,0.36,1)]`}
        >
          <div
            className={`h-full w-[344px] transition-[transform,opacity] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
              sidebarOpen ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-12 opacity-0'
            }`}
          >
            <HomeFeed
              tracks={tracks}
              favorites={favorites}
              collection={collection}
              onCollection={pickCollection}
              currentId={currentId}
              isPlaying={isPlaying}
              onPlay={(trackId, queueIds) => {
                playTrack(trackId, queueIds);
                if (window.innerWidth < 1024) setSheet('none');
              }}
              account={account}
              onConnect={() => setConnectOpen(true)}
              onRelogin={() => {
                setConnectRelogin(true);
                setConnectOpen(true);
              }}
            />
          </div>
        </aside>

        <NavRail
          className="w-[52px] max-sm:w-auto sm:w-[68px]"
          collection={collection}
          onCollection={pickCollection}
          queueOpen={sheet === 'queue'}
          onQueue={() => setSheet(sheet === 'queue' ? 'none' : 'queue')}
          onSettings={() => setSettingsOpen(true)}
          onSearchFocus={focusSearch}
          account={account}
          onAccount={() => setConnectOpen(true)}
          featuredOpen={featuredPage}
          onFeatured={() => setFeaturedPage((v) => !v)}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => toggleSidebar(!sidebarOpen)}
        />

        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto px-2.5 pb-[130px] pt-3 max-sm:pb-[206px] sm:gap-3 sm:px-5 sm:pb-[132px] sm:pt-4">
          <div className="flex shrink-0 items-center justify-between px-1">
            <div className="flex items-center gap-1.5 lg:hidden">
              <button
                type="button"
                onClick={() => setSheet('library')}
                className="rounded-full border border-black/10 bg-white/70 px-2.5 py-1 text-[10.5px] text-ink-soft"
              >
                歌单 {onlinePlaylists.length}
              </button>
            </div>
            <p className="hidden text-[10px] font-medium tracking-[0.26em] text-ink-faint lg:block">
              {featuredPage
                ? `${platformById(activePlatform()).name}精选 · 左右滑动`
                : `NOW PLAYING · ${current ? '在线歌词' : '从左边选一首歌'}`}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleFull}
                aria-label={fullscreen ? '退出全屏' : '全屏'}
                title={fullscreen ? '退出全屏（F11）' : '全屏（F11）'}
                className="grid h-8 w-8 place-items-center rounded-full text-ink-faint transition hover:bg-black/[0.05] hover:text-ink"
              >
                {fullscreen ? <FullscreenExitIcon width={16} height={16} /> : <FullscreenIcon width={16} height={16} />}
              </button>
              <button
                type="button"
                onClick={() => enterImmersive()}
                aria-label="进入沉浸模式"
                title="沉浸模式（F）"
                className="grid h-8 w-8 place-items-center rounded-full text-ink-faint transition hover:bg-black/[0.05] hover:text-ink"
              >
                <ExpandIcon width={16} height={16} />
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="打开设置"
                className="grid h-8 w-8 place-items-center rounded-full text-ink-faint transition hover:bg-black/[0.05] hover:text-ink"
              >
                <SettingsIcon width={16} height={16} />
              </button>
            </div>
          </div>

          {featuredPage ? (
            <section className="panel flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-[26px]">
              <FeaturedStage
                signedIn={Boolean(account)}
                uid={account?.uid ?? ''}
                onRequireLogin={() => {
                  setConnectRelogin(false);
                  setConnectOpen(true);
                }}
                onPlaySong={playFeaturedSong}
                onPlayPlaylist={playFeaturedPlaylist}
              />
            </section>
          ) : (
            <>
              <div className="flex shrink-0 flex-col">
              <HeroStage
                track={current}
                isPlaying={isPlaying}
                busy={playbackBusy}
                error={playError}
                onRetry={retryPlayback}
                favorite={current ? favorites.includes(current.id) : false}
                showThumb={settings.stageCover}
                onToggle={() => {
                  if (!requireLogin()) return;
                  usePlayerStore.getState().toggle();
                }}
                onToggleFavorite={() => {
                  if (!current) return;
                  const added = useLibraryStore.getState().toggleFavorite(current.id);
                  usePlayerStore.getState().pushNotice(added ? '已收藏' : '已取消收藏');
                }}
                className="h-[clamp(168px,26vh,300px)] shrink-0"
              />
              </div>

              <div className="flex min-h-0 flex-1 flex-col">
              <LyricPanel
                className="min-h-[clamp(130px,22vh,260px)] flex-1"
                track={current}
                lines={parsed?.lines ?? null}
                activeIndex={activeIndex}
                timeOffset={lyricOffset + (parsed?.offsetMs ?? 0) / 1000}
                preset={lyricPreset}
                wordByWord={wordByWord}
                onSeek={(time) =>
                  usePlayerStore
                    .getState()
                    .seek(time - lyricOffset - (parsed?.offsetMs ?? 0) / 1000)
                }
                onBrowse={focusSearch}
                emptyState={
                  <motion.div
                    className="flex min-h-[210px] flex-1 items-center justify-center"
                    initial={settings.motion === 'lite' ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-5 py-4 text-center">
                      <MusicIcon width={18} height={18} className="text-ink-faint" />
                      <p className="text-xs text-ink-faint">还没有在播放的歌曲</p>
                    </div>
                  </motion.div>
                }
              />
              </div>
            </>
          )}
        </main>
      </div>
      )}

      {/* 全屏页用自己的紧凑播放条，主界面的播放条在这里不渲染 */}
      {/* 全屏页有自己的播放条，加载与失败反馈统一浮在上方 */}
      {immersive && (playbackBusy || playError) ? (
        <div
          role="status"
          className="fixed left-1/2 top-4 z-[65] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-white/15 bg-black/55 px-3.5 py-2 text-[11px] text-white shadow-lg backdrop-blur-xl"
        >
          {playbackBusy ? <span className="player-spinner h-3.5 w-3.5" aria-hidden="true" /> : null}
          <span>{playError || '正在准备音频…'}</span>
          {playError ? (
            <button
              type="button"
              onClick={retryPlayback}
              className="rounded-full bg-white/14 px-2.5 py-1 font-medium transition hover:bg-white/22"
            >
              重试
            </button>
          ) : null}
        </div>
      ) : null}
      {immersive ? null : dock}
      {overlays}
      <CoverZoom
        cover={current?.cover}
        from={coverZoomFrom}
        phase={zoomPhase}
        onReveal={revealStage}
        onDone={handleZoomDone}
      />
      <StartupIntro
        enabled={settings.startupIntro}
        reducedMotion={settings.motion === 'lite'}
        replayToken={introReplay}
      />
    </div>
  );
}