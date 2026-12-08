import { cloneElement, forwardRef, isValidElement, useId } from "react";
import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "../lib/cn";
import { InfoHint } from "./InfoHint";
import { useReadOnly } from "./ReadOnlyContext";
import { Select } from "./Select";

const fieldBase =
  "w-full rounded-xl2 bg-white text-ink-800 placeholder:text-ink-400 ring-1 ring-inset ring-ink-200 " +
  "transition focus:outline-none focus:ring-2 focus:ring-brand-400 disabled:opacity-60";

/** Same footprint as a real input/textarea, but plain text — no ring, no focus state. */
const readOnlyBase = "w-full rounded-xl2 bg-ink-50 px-3.5 text-sm text-ink-700";

function displayValue(value: unknown, type: string | undefined): string {
  if (value === undefined || value === null || value === "") return "—";
  if (type === "password") return "••••••••";
  return String(value);
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    const readOnly = useReadOnly();
    if (readOnly) {
      return (
        <div className={cn(readOnlyBase, "flex h-11 items-center", className)}>
          {displayValue(rest.value, rest.type)}
        </div>
      );
    }
    return (
      <input ref={ref} className={cn(fieldBase, "h-11 px-3.5 text-sm", className)} {...rest} />
    );
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...rest }, ref) {
  const readOnly = useReadOnly();
  if (readOnly) {
    return (
      <div className={cn(readOnlyBase, "whitespace-pre-wrap py-2.5 leading-relaxed", className)}>
        {displayValue(rest.value, undefined)}
      </div>
    );
  }
  return (
    <textarea
      ref={ref}
      className={cn(fieldBase, "px-3.5 py-2.5 text-sm leading-relaxed resize-y", className)}
      {...rest}
    />
  );
});

export interface FieldProps {
  label?: string;
  hint?: string;
  /** Like `hint`, but behind a small "?" beside the label (hover, or tap on touch). */
  tip?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
  /**
   * The id of the control this field labels, when that isn't simply its one
   * `Input`, `Textarea` or `Select` child (those are tied to the label, message
   * and error automatically). Ties the label to it, and gives
   * the hint or error the id `${htmlFor}-msg` for the control's
   * `aria-describedby` (see {@link fieldMessageId}).
   */
  htmlFor?: string;
}

/** The id a {@link Field} gives its hint or error, for `aria-describedby`. */
export function fieldMessageId(htmlFor: string): string {
  return `${htmlFor}-msg`;
}

type ControlProps = Pick<
  InputHTMLAttributes<HTMLElement>,
  "id" | "aria-required" | "aria-invalid" | "aria-describedby"
>;

export function Field({ label, hint, tip, error, required, children, className, htmlFor }: FieldProps) {
  const autoId = useId();
  const control =
    isValidElement<ControlProps>(children) &&
    (children.type === Input || children.type === Textarea || children.type === Select)
      ? children
      : null;
  const controlId = htmlFor ?? (control ? (control.props.id ?? autoId) : undefined);
  const messageId = controlId ? fieldMessageId(controlId) : undefined;
  return (
    <div className={cn("space-y-1.5", className)}>
      {label && (
        <div className="flex items-center gap-1.5">
          <label htmlFor={controlId} className="flex items-center gap-1 text-sm font-medium text-ink-700">
            {label}
            {required && <span aria-hidden className="text-brand-600">*</span>}
          </label>
          {tip && <InfoHint title={label}>{tip}</InfoHint>}
        </div>
      )}
      {control
        ? cloneElement(control, {
            id: control.props.id ?? controlId,
            "aria-required": control.props["aria-required"] ?? (required || undefined),
            "aria-invalid": control.props["aria-invalid"] ?? (error ? true : undefined),
            "aria-describedby": control.props["aria-describedby"] ?? (error || hint ? messageId : undefined),
          })
        : children}
      {error ? (
        <p id={messageId} role="alert" className="text-xs text-danger-600">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-xs text-ink-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
