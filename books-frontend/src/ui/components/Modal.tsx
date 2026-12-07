import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "../lib/cn";
import { useDialogFocus } from "../lib/dialogFocus";
import { PanelHead, panelSurface, type PanelTone } from "../layout/dock/panel";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** max-width class, e.g. "max-w-lg". */
  size?: string;
  /**
   * An icon for the head. With it the dialog wears the app bar's panel skin
   * (paper, ink hairline, icon tile + title + one line) — see `dock/panel.tsx`.
   */
  icon?: React.ReactNode;
  iconTone?: PanelTone;
  subtitle?: React.ReactNode;
  /**
   * The children draw the whole dialog (their own surface, heading and
   * padding); the modal only supplies the backdrop, focus handling, Escape and
   * a close button. `title` is then used as the dialog's accessible name.
   */
  bare?: boolean;
  /** Extra classes for the `bare` close button, when the drawn surface is inset from the panel. */
  closeClassName?: string;
}

// The storefront's dialogs land with a soft spring; the admin is a work tool,
// so its dialogs open with a short, plain ease (no overshoot).
const SOFT_MOTION = {
  initial: { opacity: 0, y: 8, scale: 0.96 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 8, scale: 0.96 },
  transition: { type: "spring", stiffness: 320, damping: 28 },
} as const;
const CRISP_MOTION = {
  initial: { opacity: 0, scale: 0.98 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.98, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] } },
  transition: { duration: 0.16, ease: [0.33, 1, 0.68, 1] },
} as const;

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = "max-w-lg",
  icon,
  iconTone,
  subtitle,
  bare = false,
  closeClassName,
}: ModalProps) {
  const paper = Boolean(icon);
  const crisp = typeof document !== "undefined" && document.body.classList.contains("admin-theme");
  const titleId = useId();
  // Focus management: initial focus inside, Tab trapped, focus restored on close.
  const panelRef = useDialogFocus<HTMLDivElement>(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  // `createPortal` needs a real DOM `document`, which doesn't exist during
  // server-side rendering (e.g. statically prerendered/ISR pages). Client
  // components still render once on the server for the initial HTML, so
  // guard here rather than assuming a browser environment.
  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            className="absolute inset-0 bg-ink-900/40 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title && !bare ? titleId : undefined}
            aria-label={bare ? title : undefined}
            tabIndex={-1}
            className={cn(
              "relative z-10 flex max-h-[90vh] w-full flex-col outline-none",
              !bare && "overflow-hidden",
              !bare && (paper ? panelSurface : "rounded-3xl bg-white shadow-lifted"),
              size,
            )}
            {...(crisp ? CRISP_MOTION : SOFT_MOTION)}
          >
            {bare ? (
              <>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
                {/* After the content in the DOM, so the dialog's first focus
                    lands in the form, not on Close; it still sits top right. */}
                <button
                  onClick={onClose}
                  className={cn(
                    "absolute right-3 top-3 z-30 flex size-9 items-center justify-center rounded-full text-ink-500 transition hover:bg-ink-900/[0.06] hover:text-ink-800 focus-visible:outline-2 focus-visible:outline-brand-500",
                    closeClassName,
                  )}
                  aria-label="Close"
                >
                  <X className="size-5" />
                </button>
              </>
            ) : title && paper ? (
              <div className="flex shrink-0 items-center border-b border-ink-900/[0.08] pr-3">
                <PanelHead icon={icon} tone={iconTone} title={title} subtitle={subtitle} titleId={titleId} className="min-w-0 flex-1 pb-3.5 pt-4" />
                <button
                  onClick={onClose}
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-400 transition hover:bg-ink-900/[0.06] hover:text-ink-800 focus-visible:outline-2 focus-visible:outline-ink-900"
                  aria-label="Close"
                >
                  <X className="size-4.5" />
                </button>
              </div>
            ) : title ? (
              <div className="flex shrink-0 items-center justify-between border-b border-ink-100 px-5 py-4">
                <h2 id={titleId} className="font-display text-lg font-semibold text-ink-800">
                  {title}
                </h2>
                <button
                  onClick={onClose}
                  className="rounded-lg p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-600"
                  aria-label="Close"
                >
                  <X className="size-5" />
                </button>
              </div>
            ) : (
              // Title-less dialogs still need a visible, focusable way out.
              <button
                onClick={onClose}
                className="absolute right-3 top-3 z-10 rounded-lg bg-white/80 p-1 text-ink-400 transition hover:bg-ink-100 hover:text-ink-600"
                aria-label="Close"
              >
                <X className="size-5" />
              </button>
            )}
            {!bare && <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>}
            {!bare && footer && (
              <div className="flex shrink-0 justify-end gap-2 border-t border-ink-100 bg-ink-50 px-5 py-3">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
