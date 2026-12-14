export type PlatformId = 'netease' | 'qq' | 'kugou' | 'spotify' | 'ytmusic';

/** 真正接了音源、可以在播放器里播的平台（YouTube Music 还没有） */
export type OnlinePlatformId = 'netease' | 'qq' | 'kugou' | 'spotify';

export interface PlatformMeta {
  id: PlatformId;
  name: string;
  /** logo 圆点里的字符 */
  mark: string;
  color: string;
  /** 圆点文字颜色，默认白色 */
  ink?: string;
  /** 是否已经接入音源 / 可登录 */
  ready: boolean;
  /** 未接入时的说明 */
  note?: string;
  /** 平台网页版 */
  site?: string;
  /** 登录方式：扫码 / 粘 Cookie / OAuth */
  auth?: 'qr' | 'cookie' | 'oauth';
  /** 一句话说明这个平台怎么播 */
  playback?: string;
}

export const ONLINE_PLATFORM_IDS: OnlinePlatformId[] = ['netease', 'qq', 'kugou', 'spotify'];

export const PLATFORMS: PlatformMeta[] = [
  {
    id: 'netease',
    name: '网易云音乐',
    mark: '云',
    color: '#e60026',
    ready: true,
    site: 'https://music.163.com',
    auth: 'qr',
    playback: '扫码登录后可直接播放，会员曲目按账号权限走',
  },
  {
    id: 'qq',
    name: 'QQ 音乐',
    mark: '♫',
    color: '#31c27c',
    ready: true,
    note: '粘 Cookie 登录',
    site: 'https://y.qq.com',
    auth: 'cookie',
    playback: '搜索与歌词免登录可用；歌单与播放要粘网页版 Cookie，会员曲目受账号权限限制',
  },
  {
    id: 'kugou',
    name: '酷狗音乐',
    mark: 'K',
    color: '#2aa0e8',
    ready: true,
    note: '可免登录搜索',
    site: 'https://www.kugou.com',
    auth: 'cookie',
    playback: '搜索、歌词、免费曲目都能直接播；会员曲目接口给不出地址',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    mark: 'S',
    color: '#1ed760',
    ink: '#0b3d1e',
    ready: true,
    note: '授权登录',
    site: 'https://open.spotify.com',
    auth: 'oauth',
    playback: '官方不开放音频文件，歌单/搜索/封面可读，播放会跳到 Spotify',
  },
  {
    id: 'ytmusic',
    name: 'YouTube Music',
    mark: '▶',
    color: '#ff0033',
    ready: false,
    note: '暂未接入',
    site: 'https://music.youtube.com',
  },
];

export function platformById(id: PlatformId): PlatformMeta {
  return PLATFORMS.find((item) => item.id === id) ?? PLATFORMS[0];
}

/** 这个来源是不是「在线平台」，需要走接口解析地址/歌词 */
export function isOnlineSource(source: string | undefined | null): source is OnlinePlatformId {
  return !!source && (ONLINE_PLATFORM_IDS as string[]).includes(source);
}

/** 曲目来源 → 接口平台；本地/链接曲目返回 null */
export function platformOfSource(source: string | undefined | null): OnlinePlatformId | null {
  return isOnlineSource(source) ? source : null;
}
