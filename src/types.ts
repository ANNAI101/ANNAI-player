/* ============ 基础类型 ============ */

export type RepeatMode = 'off' | 'all' | 'one';

/** 歌词舞台动画预设（lizi = LIZI 粒子舞台，具体形态由 settings.liziStageId 决定） */
/** 歌词样式：focus 是经典基础样式（内部兜底），lizi 是唯一可选的粒子舞台 */
export type LyricPreset = 'focus' | 'lizi';

/** 从封面提取的三段配色 */
export interface Palette {
  /** 高饱和主色，用于高亮歌词、进度条 */
  accent: string;
  /** 中调过渡色 */
  mid: string;
  /** 深色基底 */
  deep: string;
}

/* ============ 曲目 ============ */

/** 曲目来源：本地文件 / 在线链接 / 各在线平台曲目 */
export type TrackSource = 'local' | 'link' | 'netease' | 'qq' | 'kugou' | 'spotify';

export interface Track {
  /** 由「文件名 + 大小」或「链接 id」推导，重复导入时保持一致 */
  id: string;
  title: string;
  artist: string;
  album: string;
  /** 秒；读不到时为 0 */
  duration: number;
  fileName: string;
  fileSize: number;
  mime: string;
  /** 小尺寸封面 data URL，或在线封面地址 */
  cover?: string;
  palette: Palette;
  /** LRC 原文；在线曲目会持久化，本地曲目仅当前会话有效 */
  lrcText?: string;
  /** 匹配到的歌词文件名 */
  lrcName?: string;
  /** 本地文件是 Object URL，在线曲目是远程地址 */
  url?: string;
  source?: TrackSource;
  /** 在线曲目的稳定标识，用于去重 */
  remoteId?: string;
  /** 在线播放地址的解析时间，太久要重新取 */
  resolvedAt?: number;
  addedAt: number;
}

/** 链接解析出来的曲目数据 */
export interface RemoteTrackData {
  sourceId: string;
  title: string;
  artist: string;
  album?: string;
  cover?: string;
  audioUrl: string;
  lrcText?: string;
  lrcName?: string;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
}

/* ============ 导入 ============ */

export interface ImportIssue {
  fileName: string;
  reason: string;
}

export interface ImportReport {
  added: number;
  matchedLyrics: number;
  issues: ImportIssue[];
}

/* ============ 歌词 ============ */

/** 一个逐字单元：可以是单字，也可以是一个带时间标签的词块 */
export interface Word {
  /** 起始时间，秒 */
  t: number;
  text: string;
}

export interface LyricLine {
  /** 行开始，秒 */
  time: number;
  /** 行结束（下一行开始），秒 */
  end: number;
  text: string;
  /** 同一时间点的第二行（常见于原文 / 翻译对照歌词） */
  translation?: string;
  /** 逐字时间；没有逐字标签时按字数均分回退 */
  words: Word[];
}

export interface LyricMeta {
  title?: string;
  artist?: string;
  album?: string;
  by?: string;
}

export interface ParsedLyric {
  lines: LyricLine[];
  /** LRC 自带的 [offset:] 毫秒值 */
  offsetMs: number;
  meta: LyricMeta;
}

/* ============ 音频 ============ */

export interface AudioMeta {
  title?: string;
  artist?: string;
  album?: string;
  /** ID3 APIC 里的原始图片 Blob */
  cover?: Blob;
}
