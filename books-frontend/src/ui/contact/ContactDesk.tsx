"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bug,
  CreditCard,
  HelpCircle,
  Lightbulb,
  Newspaper,
  Package,
  ShieldAlert,
  type LucideIcon,
} from "lucide-react";
import { CONTACT_TOPICS, isContactTopicId, type ContactTopicId } from "../../core/contact/topics";
import { cn } from "../lib/cn";
import { Flip, gsap, prefersReducedMotion, useGSAP } from "../lib/gsap";
import { ContactForm } from "./ContactForm";
import { TOPIC_HELP } from "./topicHelp";

const ICONS: Record<ContactTopicId, LucideIcon> = {
  order: Package,
  billing: CreditCard,
  bug: Bug,
  privacy: ShieldAlert,
  press: Newspaper,
  other: HelpCircle,
};

const TINTS: Record<ContactTopicId, string> = {
  order: "bg-brand-100 text-brand-700",
  billing: "bg-accent-100 text-accent-800",
  bug: "bg-ink-100 text-ink-700",
  privacy: "bg-success-100 text-success-800",
  press: "bg-brand-50 text-brand-600",
  other: "bg-paper-300 text-ink-700",
};

const TILTS = ["-rotate-[1.2deg]", "rotate-[0.8deg]", "-rotate-[0.4deg]", "rotate-[1.1deg]", "-rotate-[0.9deg]", "rotate-[0.5deg]"];

/**
 * "Choose your path": the visitor first picks what their note is about from six
 * postage-stamp cards. Picking one Flips the cards into a compact row of
 * stamps, shows two self-serve answers for that topic (often enough), and
 * opens the "Dear Hugo" letter with the topic already set.
 *
 * `?topic=<id>` deep-links straight to the letter (e.g. from an order email).
 */
export function ContactDesk({ privacyUrl, mascotUrl }: { privacyUrl?: string; mascotUrl?: string | null }) {
  const root = useRef<HTMLDivElement>(null);
  const [topic, setTopic] = useState<ContactTopicId | null>(null);
  const flipState = useRef<Flip.FlipState | null>(null);
  const deepLinked = useRef(false);

  // Deep link: /contact?topic=order
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("topic");
    if (isContactTopicId(t)) {
      deepLinked.current = true;
      setTopic(t);
    }
  }, []);

  const pick = (t: ContactTopicId) => {
    if (t === topic) return;
    if (!prefersReducedMotion()) flipState.current = Flip.getState(root.current!.querySelectorAll("[data-topic-card]"));
    setTopic(t);
  };

  // Play the Flip after React has re-laid out the cards.
  useLayoutEffect(() => {
    const state = flipState.current;
    flipState.current = null;
    if (!state) return;
    Flip.from(state, { duration: 0.65, ease: "power3.inOut", stagger: 0.025, nested: true });
  }, [topic]);

  // The first pick opens the letter: reveal it and bring it into view
  // (not on a deep link — the visitor is already where they meant to be).
  const revealed = useRef(false);
  useGSAP(
    () => {
      if (!topic || revealed.current) return;
      revealed.current = true;
      const reduce = prefersReducedMotion();
      if (!reduce) {
        gsap.from("[data-desk-open] > *", { y: 40, autoAlpha: 0, duration: 0.7, stagger: 0.12, ease: "power3.out", delay: 0.25 });
      }
      if (!deepLinked.current) {
        gsap.to(window, { scrollTo: { y: root.current!, offsetY: 96 }, duration: reduce ? 0 : 0.8, ease: "power2.inOut" });
      }
    },
    { scope: root, dependencies: [topic] },
  );

  const help = topic ? TOPIC_HELP[topic] : null;

  return (
    <div ref={root} className="scroll-mt-24">
      <div className={cn("flex items-end justify-between gap-4", topic ? "mb-5" : "mb-8")}>
        <h2 className="font-editorial text-3xl font-semibold tracking-[-0.015em] text-ink-900 sm:text-4xl">
          {topic ? "Writing about" : "What's your note about?"}
        </h2>
        {!topic && <p className="hidden font-hand text-2xl text-brand-600 sm:block">pick a stamp ↓</p>}
      </div>

      <div
        role="radiogroup"
        aria-label="What's your note about?"
        className={cn(
          topic
            ? "flex flex-wrap gap-2.5"
            : "grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6",
        )}
      >
        {CONTACT_TOPICS.map((t, i) => {
          const Icon = ICONS[t.id];
          const h = TOPIC_HELP[t.id];
          const selected = topic === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-topic-card
              data-flip-id={t.id}
              onClick={() => pick(t.id)}
              className={cn(
                "group stamp-edge text-left transition-[transform,box-shadow] duration-300 focus-visible:outline-none",
                "focus-visible:[&>div]:ring-2 focus-visible:[&>div]:ring-ink-900",
                topic
                  ? cn("p-1", selected ? "bg-brand-500" : "bg-white hover:-translate-y-0.5")
                  : cn("bg-white p-2 shadow-soft hover:-translate-y-1.5 hover:rotate-0 hover:shadow-lifted", TILTS[i % TILTS.length]),
              )}
            >
              <div
                className={cn(
                  "flex h-full",
                  topic
                    ? cn("items-center gap-2 px-3 py-2", selected ? "bg-brand-500 text-white" : "bg-paper-50 text-ink-700")
                    : "flex-col gap-4 border border-ink-900/[0.06] bg-paper-50 p-6",
                )}
              >
                <span
                  className={cn(
                    "flex shrink-0 items-center justify-center rounded-2xl",
                    topic ? "size-6 rounded-lg bg-transparent" : cn("size-12", TINTS[t.id]),
                  )}
                >
                  <Icon className={topic ? "size-4" : "size-6"} strokeWidth={1.75} />
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block font-display font-semibold",
                      topic ? "text-sm" : "text-xl text-ink-900",
                    )}
                  >
                    {h.title}
                  </span>
                  {!topic && <span className="mt-1.5 block text-sm leading-relaxed text-ink-600">{h.blurb}</span>}
                </span>
                {!topic && (
                  <span className="mt-auto inline-flex items-center gap-1 pt-2 font-hand text-xl text-brand-600 transition-transform group-hover:translate-x-1">
                    write about this <ArrowRight className="size-4" />
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {topic && help && (
        <div data-desk-open className="mt-10 grid items-start gap-8 lg:mt-12 lg:grid-cols-[1fr_1.6fr] lg:gap-12">
          <aside aria-labelledby="quick-answers" className="lg:sticky lg:top-28">
            <p id="quick-answers" className="flex items-center gap-2 font-hand text-2xl text-ink-700">
              <Lightbulb className="size-5 text-accent-500" />
              Before you write — this might help
            </p>
            <ul className="mt-4 space-y-4">
              {help.answers.map((ans) => {
                const href = ans.href === "privacy" ? privacyUrl : ans.href;
                return (
                  <li key={ans.q} className="rounded-2xl border border-ink-900/[0.07] bg-white p-5 shadow-soft">
                    <p className="font-display font-semibold text-ink-900">{ans.q}</p>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-600">{ans.a}</p>
                    {href && ans.linkLabel && (
                      <Link
                        href={href}
                        className="group mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700"
                      >
                        {ans.linkLabel}
                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-5 text-sm text-ink-500">Still need us? Your letter goes straight to a person on our team.</p>
          </aside>

          <ContactForm
            privacyUrl={privacyUrl}
            mascotUrl={mascotUrl}
            topic={topic}
            onTopicChange={(t) => pick(t)}
            hideTopics
          />
        </div>
      )}
    </div>
  );
}
