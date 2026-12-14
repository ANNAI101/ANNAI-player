import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { usePlayerStore } from '../store/usePlayerStore';

export function Toasts() {
  const notice = usePlayerStore((s) => s.notice);
  const reduceMotion = useReducedMotion();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+150px)] z-[80] flex justify-center px-4">
      <AnimatePresence mode="wait">
        {notice ? (
          <motion.div
            key={notice.id}
            role="status"
            className="glass max-w-[min(560px,92vw)] rounded-full px-4 py-2 text-[12px] text-ink shadow-2xl"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            {notice.text}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
