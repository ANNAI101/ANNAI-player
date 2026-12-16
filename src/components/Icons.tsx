import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

const base = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

export function PlayIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="7" y="5" width="3.4" height="14" rx="1.2" fill="currentColor" stroke="none" />
      <rect x="13.6" y="5" width="3.4" height="14" rx="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PrevIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M18 5.5v13L9 12z" fill="currentColor" stroke="none" />
      <rect x="5" y="5.5" width="2.2" height="13" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function NextIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M6 5.5v13L15 12z" fill="currentColor" stroke="none" />
      <rect x="16.8" y="5.5" width="2.2" height="13" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function RepeatIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M6 8h11l-3-3" />
      <path d="M18 16H7l3 3" />
    </svg>
  );
}

export function RepeatOneIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M6 8h11l-3-3" />
      <path d="M18 16H7l3 3" />
      <text x="12" y="14.2" textAnchor="middle" fontSize="7.5" fill="currentColor" stroke="none">
        1
      </text>
    </svg>
  );
}

export function ShuffleIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M5 7h3.2l7.6 10H19" />
      <path d="M5 17h3.2l2-2.6" />
      <path d="M16.4 9.2 19 7l-2.6-2.2" />
      <path d="M16.4 14.8 19 17l-2.6 2.2" />
    </svg>
  );
}

export function VolumeIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M5 9.6h3L12 6v12l-4-3.6H5z" />
      <path d="M15.5 9.5a3.6 3.6 0 0 1 0 5" />
      <path d="M17.8 7.2a7 7 0 0 1 0 9.6" />
    </svg>
  );
}

export function MuteIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M5 9.6h3L12 6v12l-4-3.6H5z" />
      <path d="M16 9.8l4 4.4M20 9.8l-4 4.4" />
    </svg>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M12 3.4v2.3M12 18.3v2.3M4.8 7.7l2 1.2M17.2 15.1l2 1.2M4.8 16.3l2-1.2M17.2 8.9l2-1.2" />
    </svg>
  );
}

export function QueueIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M5 7h9M5 12h9M5 17h6" />
      <path d="M17.4 10.4v6.2" />
      <circle cx="16.1" cy="17.3" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function HeartIcon({ filled, ...props }: IconProps & { filled?: boolean }) {
  return (
    <svg {...base} {...props}>
      <path
        d="M12 19.4 5.7 13a4 4 0 0 1 0-5.7 4 4 0 0 1 5.7 0l.6.6.6-.6a4 4 0 0 1 5.7 0 4 4 0 0 1 0 5.7z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M7 7l10 10M17 7 7 17" />
    </svg>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M4.6 8.3a1.7 1.7 0 0 1 1.7-1.7h2.9l1.7 2h6.1a1.7 1.7 0 0 1 1.7 1.7v6.3a1.7 1.7 0 0 1-1.7 1.7H6.3a1.7 1.7 0 0 1-1.7-1.7z" />
    </svg>
  );
}

export function MusicIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="7.6" cy="17.2" r="2.6" />
      <circle cx="17.4" cy="15.2" r="2.2" />
      <path d="M10.2 17.2V7.2l9.4-2v7.8" />
    </svg>
  );
}

export function TextIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M5 6.5h9M9.5 6.5V18" />
      <path d="M15 12h4.5M17.2 12v6.2" />
    </svg>
  );
}

export function ChevronIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M9.5 6 15 12l-5.5 6" />
    </svg>
  );
}

export function DiscIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="12" cy="12" r="8.4" />
      <circle cx="12" cy="12" r="2.2" />
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="11" cy="11" r="5.6" />
      <path d="M15.2 15.2 19 19" />
    </svg>
  );
}

/** 进入沉浸模式 */
export function ExpandIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M9 4H4v5M15 4h5v5M15 20h5v-5M9 20H4v-5" />
    </svg>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.6V12l3 1.9" />
    </svg>
  );
}

/** 队列拖拽把手 */
export function GripIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="9" cy="6.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="6.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="17.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="17.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M10.4 13.6a3.4 3.4 0 0 0 4.8 0l2.4-2.4a3.4 3.4 0 0 0-4.8-4.8l-1 1" />
      <path d="M13.6 10.4a3.4 3.4 0 0 0-4.8 0l-2.4 2.4a3.4 3.4 0 0 0 4.8 4.8l1-1" />
    </svg>
  );
}

export function LibraryIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="4.4" y="5" width="4.2" height="14" rx="1.2" />
      <rect x="10.2" y="5" width="4.2" height="14" rx="1.2" />
      <path d="M16.4 6.2l3.2-.9v12.4l-3.2.9z" />
    </svg>
  );
}

/** 插头：连接在线平台 */
export function PlugIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M9 3.2v4.4M15 3.2v4.4" />
      <path d="M6.6 7.6h10.8v3.6a5.4 5.4 0 0 1-10.8 0z" />
      <path d="M12 16.6v4.2" />
    </svg>
  );
}

export function UserIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="12" cy="8.6" r="3.6" />
      <path d="M4.8 20c.7-3.6 3.6-5.6 7.2-5.6s6.5 2 7.2 5.6" />
    </svg>
  );
}

export function ExternalIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M13.6 5H19v5.4M19 5l-7.2 7.2" />
      <path d="M18 14.4V18a1.6 1.6 0 0 1-1.6 1.6H6A1.6 1.6 0 0 1 4.4 18V7.6A1.6 1.6 0 0 1 6 6h3.6" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M5 12.6 9.8 17.4 19 6.6" />
    </svg>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M15 5.5 8.5 12 15 18.5" />
    </svg>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M4.6 11.2 12 4.4l7.4 6.8" />
      <path d="M6.4 10.2V19h4.2v-4.2h2.8V19h4.2v-8.8" />
    </svg>
  );
}

export function StarIcon({ filled, ...props }: IconProps & { filled?: boolean }) {
  return (
    <svg {...base} {...props}>
      <path
        d="m12 4.6 2.35 4.9 5.35.72-3.9 3.72.96 5.32L12 16.72 7.24 19.26l.96-5.32-3.9-3.72 5.35-.72z"
        fill={filled ? 'currentColor' : 'none'}
      />
    </svg>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M5 9h5.4M14.6 9H19M5 15h2.4M11.6 15H19" />
      <circle cx="12.6" cy="9" r="2.1" />
      <circle cx="9.6" cy="15" r="2.1" />
    </svg>
  );
}

export function FullscreenIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M4 9V6.6A2.6 2.6 0 0 1 6.6 4H9" />
      <path d="M15 4h2.4A2.6 2.6 0 0 1 20 6.6V9" />
      <path d="M20 15v2.4a2.6 2.6 0 0 1-2.6 2.6H15" />
      <path d="M9 20H6.6A2.6 2.6 0 0 1 4 17.4V15" />
    </svg>
  );
}

export function FullscreenExitIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M9 4v2.4A2.6 2.6 0 0 1 6.4 9H4" />
      <path d="M20 9h-2.4A2.6 2.6 0 0 1 15 6.4V4" />
      <path d="M15 20v-2.4a2.6 2.6 0 0 1 2.6-2.6H20" />
      <path d="M4 15h2.4A2.6 2.6 0 0 1 9 17.6V20" />
    </svg>
  );
}

export function SparkIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path d="M12 4.2l1.5 4.3 4.3 1.5-4.3 1.5L12 15.8l-1.5-4.3L6.2 10l4.3-1.5z" />
      <path d="M18.4 15.6l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z" />
    </svg>
  );
}
