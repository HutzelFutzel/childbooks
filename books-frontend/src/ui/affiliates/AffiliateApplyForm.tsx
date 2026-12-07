"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Send } from "lucide-react";
import { Button } from "../components/Button";
import { Input, Textarea } from "../components/Input";
import { cn } from "../lib/cn";
import { gsap, prefersReducedMotion } from "../lib/gsap";
import { SealedEnvelope } from "../letters/SealedEnvelope";
import { LetterChips, LetterLabel, letterField } from "../letters/LetterParts";
import { backendFetch } from "../../platform/backend";
import { useAuthStore, useIsSignedIn } from "../../state/authStore";
import {
  AFFILIATE_AUDIENCE_IDS,
  AFFILIATE_AUDIENCE_LABELS,
  AFFILIATE_CHANNEL_IDS,
  AFFILIATE_CHANNEL_LABELS,
  type AffiliateAudienceId,
  type AffiliateChannelId,
} from "../../core/affiliates/application";

/**
 * Public affiliate application, written as a letter to the team. Posts to the
 * tokenless `/affiliate-applications` endpoint (Firestore + Slack + ack email).
 * Approval is manual — this never creates a Rewardful partner on its own.
 *
 * On success the letter is sealed into an envelope (`SealedEnvelope`).
 */
export function AffiliateApplyForm({ privacyUrl, brand }: { privacyUrl?: string; brand: string }) {
  const user = useAuthStore((s) => s.user);
  const signedIn = useIsSignedIn();
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [channel, setChannel] = useState<AffiliateChannelId>("instagram");
  const [channelUrl, setChannelUrl] = useState("");
  const [audience, setAudience] = useState<AffiliateAudienceId>("1k_10k");
  const [pitch, setPitch] = useState("");
  const [company, setCompany] = useState("");
  const [busy, setBusy] = useState(false);
  const [ref, setRef] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const openedAt = useRef(typeof performance !== "undefined" ? performance.now() : Date.now());
  const elapsedMs = () =>
    Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - openedAt.current);

  useEffect(() => {
    if (!signedIn || !user) return;
    setName((n) => n || user.displayName || "");
    setEmail((e) => e || user.email || "");
  }, [signedIn, user]);

  // Bring the sealed envelope into view: the letter it replaces was much taller.
  const sentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref === null) return;
    sentRef.current?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [ref]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await backendFetch("/affiliate-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, channel, channelUrl, audience, pitch, company, elapsedMs: elapsedMs() }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? "Could not submit your application.");
      }
      const body = (await res.json().catch(() => null)) as { ref?: string } | null;
      // Fold the letter away before the envelope takes its place.
      if (formRef.current && !prefersReducedMotion()) {
        await gsap.to(formRef.current, { y: 30, scaleY: 0.6, autoAlpha: 0, duration: 0.4, ease: "power2.in", transformOrigin: "50% 100%" });
      }
      setRef(body?.ref ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit your application.");
    } finally {
      setBusy(false);
    }
  };

  if (ref !== null) {
    return (
      <div ref={sentRef} role="status" className="flex scroll-mt-28 flex-col items-center px-4 py-6 text-center sm:py-10">
        <SealedEnvelope initial={brand} className="max-w-[18rem]" />
        <p className="mt-8 font-hand text-2xl text-brand-600">Sealed & sent!</p>
        <h3 className="mt-1 font-editorial text-2xl font-semibold text-ink-900">Your application is on its way</h3>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-600">
          Thanks, {name.split(" ")[0] || "friend"}. We read every application by hand and will email{" "}
          <span className="font-medium text-ink-900">{email}</span>, usually within a few business days.
        </p>
        {ref && (
          <p className="mt-4 inline-flex items-center gap-2 rounded-xl border border-dashed border-ink-900/20 bg-white/80 px-3.5 py-2 text-xs">
            <span className="font-semibold uppercase tracking-[0.08em] text-ink-400">Ref.</span>
            <span className="font-mono font-semibold text-ink-900">{ref}</span>
          </p>
        )}
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      className="paper-letter relative overflow-hidden rounded-[1.75rem] border border-ink-900/10 px-6 pb-7 pt-8 shadow-lifted sm:px-10 sm:pb-9 sm:pl-14 sm:pt-10"
    >
      <p aria-hidden className="font-hand text-3xl leading-none text-ink-800 sm:text-[2.1rem]">
        Dear {brand} team,
      </p>

      {error && (
        <div className="mt-5 flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm text-danger-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="mt-6 space-y-6">
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <LetterLabel htmlFor={id("name")}>My name is</LetterLabel>
            <Input id={id("name")} value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" placeholder="Your name" className={letterField} />
          </div>
          <div>
            <LetterLabel htmlFor={id("email")}>and you can reach me at</LetterLabel>
            <Input id={id("email")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="you@example.com" className={letterField} />
          </div>
        </div>

        <LetterChips
          label="I mostly share on"
          value={channel}
          onChange={setChannel}
          options={AFFILIATE_CHANNEL_IDS.map((v) => ({ value: v, label: AFFILIATE_CHANNEL_LABELS[v] }))}
        />

        <div>
          <LetterLabel htmlFor={id("url")}>where you can find me at</LetterLabel>
          <Input id={id("url")} type="url" value={channelUrl} onChange={(e) => setChannelUrl(e.target.value)} required autoComplete="url" placeholder="https://" className={letterField} />
        </div>

        <LetterChips
          label="and my audience is about"
          value={audience}
          onChange={setAudience}
          options={AFFILIATE_AUDIENCE_IDS.map((v) => ({ value: v, label: AFFILIATE_AUDIENCE_LABELS[v] }))}
        />

        <div>
          <LetterLabel htmlFor={id("pitch")}>A little about me and how I'd share {brand}:</LetterLabel>
          <Textarea
            id={id("pitch")}
            rows={5}
            value={pitch}
            onChange={(e) => setPitch(e.target.value)}
            required
            minLength={20}
            placeholder="I make content for parents of little ones, and I'd love to recommend personalized books in my holiday gift guide…"
            className={cn(letterField, "resize-none leading-8")}
          />
        </div>
      </div>

      <div aria-hidden="true" className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden">
        <label>
          Company
          <input type="text" name="company" tabIndex={-1} autoComplete="off" value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
      </div>

      <div className="mt-8 flex flex-col-reverse gap-4 sm:flex-row sm:items-end sm:justify-between">
        <p className="max-w-xs text-xs leading-relaxed text-ink-500">
          We use your details only to review your application and reply.
          {privacyUrl && (
            <>
              {" "}
              <a href={privacyUrl} target="_blank" rel="noreferrer" className="underline decoration-ink-300 underline-offset-2 hover:text-ink-800">
                Privacy Policy
              </a>
            </>
          )}
        </p>
        <div className="flex flex-col items-stretch gap-1 sm:items-end">
          <span aria-hidden className="font-hand text-xl text-ink-500">
            Warmly, {name.trim().split(" ")[0] || "me"}
          </span>
          <Button type="submit" size="lg" loading={busy} leftIcon={<Send className="size-4" />} className="font-display">
            Seal &amp; send application
          </Button>
        </div>
      </div>
    </form>
  );
}
