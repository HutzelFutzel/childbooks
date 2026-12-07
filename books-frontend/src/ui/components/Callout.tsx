import type { ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Sparkles,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../lib/cn";

export type CalloutTone = "info" | "success" | "warning" | "danger" | "brand";

const TONES: Record<CalloutTone, { wrap: string; icon: string; defaultIcon: LucideIcon }> = {
  info: {
    wrap: "border-ink-200 bg-ink-50 text-ink-700",
    icon: "text-ink-400",
    defaultIcon: Info,
  },
  success: {
    wrap: "border-success-200 bg-success-50 text-success-800",
    icon: "text-success-500",
    defaultIcon: CheckCircle2,
  },
  warning: {
    wrap: "border-accent-200 bg-accent-50 text-accent-800",
    icon: "text-accent-500",
    defaultIcon: AlertTriangle,
  },
  danger: {
    wrap: "border-danger-200 bg-danger-50 text-danger-800",
    icon: "text-danger-500",
    defaultIcon: XCircle,
  },
  brand: {
    wrap: "border-brand-200 bg-brand-50 text-brand-800",
    icon: "text-brand-600",
    defaultIcon: Sparkles,
  },
};

export interface CalloutProps {
  tone?: CalloutTone;
  title?: ReactNode;
  children?: ReactNode;
  /** Trailing action(s), e.g. a Button — kept on the same row on wide layouts. */
  action?: ReactNode;
  icon?: LucideIcon | null;
  className?: string;
}

/**
 * One consistent inline message surface (info / success / warning / danger /
 * brand). Replaces the ad-hoc amber/emerald/brand boxes scattered across the
 * studio so every notice reads the same.
 */
export function Callout({ tone = "info", title, children, action, icon, className }: CalloutProps) {
  const t = TONES[tone];
  const Icon = icon === null ? null : (icon ?? t.defaultIcon);
  return (
    <div
      className={cn(
        "flex flex-wrap items-start gap-x-3 gap-y-2 rounded-2xl border px-3.5 py-2.5",
        t.wrap,
        className,
      )}
    >
      {Icon && <Icon className={cn("mt-0.5 size-4 shrink-0", t.icon)} />}
      <div className="min-w-0 flex-1 text-xs leading-relaxed">
        {title && <p className="text-sm font-semibold">{title}</p>}
        {children && <div className={cn(title && "mt-0.5 opacity-90")}>{children}</div>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}
