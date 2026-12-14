import type { ReactNode } from 'react';
import type { Account } from '../store/useAccountStore';
import { ChevronIcon, HeartIcon, LibraryIcon, QueueIcon, SearchIcon, SettingsIcon, SparkIcon, UserIcon } from './Icons';

interface NavRailProps {
  collection: string;
  onCollection: (id: string) => void;
  queueOpen: boolean;
  onQueue: () => void;
  onSettings: () => void;
  onSearchFocus: () => void;
  account: Account | null;
  onAccount: () => void;
  /** 精选页是否打开 */
  featuredOpen?: boolean;
  onFeatured?: () => void;
  /** 宽屏下收起 / 展开左侧「我的音乐」 */
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  className?: string;
}

/** 中间那条竖向导航：图标 + 两个字的标签，和参考图一致 */
export function NavRail({
  collection,
  onCollection,
  queueOpen,
  onQueue,
  onSettings,
  onSearchFocus,
  account,
  onAccount,
  featuredOpen = false,
  onFeatured,
  sidebarOpen = true,
  onToggleSidebar,
  className,
}: NavRailProps) {
  return (
    <nav
      className={`nav-rail flex h-full shrink-0 flex-col items-center border-x border-white/60 bg-white/55 max-sm:fixed max-sm:inset-x-3 max-sm:bottom-[max(10px,env(safe-area-inset-bottom))] max-sm:z-50 max-sm:h-[64px] max-sm:flex-row max-sm:rounded-[22px] max-sm:border max-sm:bg-white/90 max-sm:shadow-[0_18px_44px_-22px_rgba(30,24,16,0.55)] max-sm:backdrop-blur-xl ${className ?? ''}`}
      aria-label="主导航"
    >
      <div className="flex flex-1 flex-col items-center gap-1 pt-4 max-sm:flex-row max-sm:justify-around max-sm:gap-0 max-sm:p-1 sm:gap-1.5 sm:pt-7">
        <RailButton
          label="曲库"
          active={collection === 'all'}
          onClick={() => onCollection('all')}
          icon={<LibraryIcon width={19} height={19} />}
        />
        <RailButton
          label="收藏"
          active={collection === 'favorites'}
          onClick={() => onCollection('favorites')}
          icon={<HeartIcon width={18} height={18} />}
        />
        <RailButton
          label="队列"
          active={queueOpen}
          onClick={onQueue}
          icon={<QueueIcon width={18} height={18} />}
        />
        {onFeatured ? (
          <RailButton
            label="精选"
            active={featuredOpen}
            onClick={onFeatured}
            icon={<SparkIcon width={18} height={18} />}
          />
        ) : null}
        <RailButton
          label={account ? '我的' : '登录'}
          active={false}
          onClick={onAccount}
          icon={<UserIcon width={18} height={18} />}
          className="sm:hidden"
        />
        {onToggleSidebar ? (
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={sidebarOpen ? '收起左侧栏' : '展开左侧栏'}
            title={sidebarOpen ? '收起左侧栏' : '展开左侧栏'}
            className="hidden w-[44px] flex-col items-center gap-1 rounded-2xl py-2 text-ink-faint transition duration-300 hover:bg-white/45 hover:text-ink-soft sm:w-[58px] sm:py-2.5 lg:flex"
          >
            <ChevronIcon
              width={18}
              height={18}
              style={{
                transform: sidebarOpen ? 'rotate(180deg)' : 'none',
                transition: 'transform 420ms cubic-bezier(0.22,1,0.36,1)',
              }}
            />
            <span className="text-[9.5px] tracking-[0.04em] sm:text-[10.5px] sm:tracking-[0.08em]">
              {sidebarOpen ? '收起' : '展开'}
            </span>
          </button>
        ) : null}
      </div>

      <div className="flex flex-col items-center gap-1.5 pb-4 max-sm:hidden sm:gap-2 sm:pb-6">
        <button
          type="button"
          onClick={onSearchFocus}
          aria-label="搜索"
          title="搜索歌曲"
          className="grid h-8 w-8 place-items-center rounded-full text-ink-faint sm:h-9 sm:w-9 transition hover:bg-black/[0.05] hover:text-ink"
        >
          <SearchIcon width={17} height={17} />
        </button>
        <button
          type="button"
          onClick={onSettings}
          aria-label="设置"
          title="设置"
          className="grid h-8 w-8 place-items-center rounded-full text-ink-faint sm:h-9 sm:w-9 transition hover:bg-black/[0.05] hover:text-ink"
        >
          <SettingsIcon width={17} height={17} />
        </button>
        <button
          type="button"
          onClick={onAccount}
          aria-label={account ? `账号：${account.nickname}` : '登录 / 连接在线平台'}
          title={account ? `${account.nickname} · 网易云` : '登录 / 连接在线平台'}
          className={`relative mt-1 grid h-8 w-8 place-items-center overflow-hidden rounded-full sm:h-9 sm:w-9 text-[12px] font-semibold ring-2 ring-white/70 transition ${
            account
              ? 'bg-ink text-white hover:ring-black/10'
              : 'bg-[#e7e1d7] text-ink-soft hover:bg-[#ded7ca]'
          }`}
        >
          {account?.avatar ? (
            <img src={account.avatar} alt="" className="h-full w-full object-cover" />
          ) : account ? (
            account.nickname.slice(0, 1)
          ) : (
            <UserIcon width={16} height={16} />
          )}
          {account ? (
            <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[#faf8f4]" />
          ) : null}
        </button>
      </div>
    </nav>
  );
}

function RailButton({
  label,
  icon,
  active,
  onClick,
  className = '',
}: {
  label: string;
  icon: ReactNode;
  active: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-[44px] flex-col items-center gap-1 rounded-2xl py-2 transition duration-300 max-sm:w-auto max-sm:flex-1 max-sm:gap-0.5 max-sm:py-1.5 sm:w-[58px] sm:gap-1 sm:py-2.5 ${
        active
          ? 'bg-white/70 text-ink shadow-[0_10px_23px_-18px_rgba(30,24,16,0.9)] ring-1 ring-white/70'
          : 'text-ink-faint hover:-translate-y-0.5 hover:bg-white/45 hover:text-ink-soft'
      } ${className}`}
    >
      {icon}
      <span className="text-[9.5px] tracking-[0.04em] sm:text-[10.5px] sm:tracking-[0.08em]">{label}</span>
    </button>
  );
}