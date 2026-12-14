import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

/**
 * 统一的浮层动画容器。App 里所有「打开/关闭」的面板都走这里，
 * 用 AnimatePresence 补上原来 CSS 方案缺失的退出动画。
 */

type Placement = 'center' | 'left' | 'right';

interface OverlayProps {
  open: boolean;
  /** 抽屉用 left/right 从侧边滑入，弹窗用 center 缩放淡入 */
  placement?: Placement;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  /** z-index 层级 */
  z?: number;
}

/** 侧滑抽屉 + 遮罩（歌单 / 队列） */
export function SheetOverlay({
  open,
  placement = 'left',
  onClose,
  children,
  className = '',
  z = 60,
}: OverlayProps) {
  const reduceMotion = useReducedMotion();
  const sign = placement === 'right' ? 1 : -1;
  return (
    <AnimatePresence>
      {open ? (
        <>
          <motion.div
            key="scrim"
            className="fixed inset-0 bg-black/20"
            style={{ zIndex: z }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            key="sheet"
            className={className}
            style={{ zIndex: z + 1 }}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: sign * 48 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: sign * 40 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            {children}
          </motion.div>
        </>
      ) : null}
    </AnimatePresence>
  );
}
