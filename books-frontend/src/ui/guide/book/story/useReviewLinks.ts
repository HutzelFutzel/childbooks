"use client";

/**
 * Cards beside their words, joined by a line.
 *
 * Each card in the rail sits at the height of the change it is about, like a
 * comment in a margin, and is pushed down only when it would overlap the card
 * above. The rail's card layer moves with the page, so a card scrolls with its
 * words. A thin curve joins each open change to its card; it starts in the
 * gutter right of the text (never across words) and is drawn in when the review
 * opens and drawn out when the change is decided.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { StoryRevisionDecision } from "../../../../core/story/revision";
import { gsap, prefersReducedMotion } from "../../../lib/gsap";
import { KIND_COLORS } from "./pageStyle";
import type { ChangeView } from "./reviewModel";

const SVG = "http://www.w3.org/2000/svg";
const CARD_GAP = 12;
const CARD_TOP = 10;

interface Link {
  path: SVGPathElement;
  dot: SVGCircleElement;
  /** How much of the line is drawn, 0..1. */
  p: number;
  kind: ChangeView["kind"];
}

export function useReviewLinks({
  enabled,
  reviewId,
  views,
  decisions,
  active,
  bodyRef,
  scrollerRef,
  pageRef,
  railViewRef,
  layerRef,
  svgRef,
  spacerRef,
}: {
  enabled: boolean;
  reviewId: string | null;
  views: ChangeView[];
  decisions: Record<string, StoryRevisionDecision> | undefined;
  active: string | null;
  bodyRef: RefObject<HTMLElement | null>;
  scrollerRef: RefObject<HTMLElement | null>;
  pageRef: RefObject<HTMLElement | null>;
  railViewRef: RefObject<HTMLElement | null>;
  layerRef: RefObject<HTMLElement | null>;
  svgRef: RefObject<SVGSVGElement | null>;
  spacerRef: RefObject<HTMLElement | null>;
}) {
  const links = useRef(new Map<string, Link>());
  const placed = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;

  /** Put every card beside its words; glide when a card above folds or unfolds. */
  const layout = useRef(() => {});
  layout.current = () => {
    const scroller = scrollerRef.current, view = railViewRef.current, layer = layerRef.current;
    if (!enabled || !scroller || !view || !layer) return;
    const offset = view.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const scrollerTop = scroller.getBoundingClientRect().top;
    let floor = CARD_TOP;
    const animate = placed.current && !prefersReducedMotion();
    for (const change of views) {
      const card = layer.querySelector<HTMLElement>(`[data-card="${change.id}"]`);
      const anchor = scroller.querySelector<HTMLElement>(`[data-anchor="${change.id}"]`);
      if (!card) continue;
      const y = anchor ? anchor.getBoundingClientRect().top - scrollerTop + scroller.scrollTop - offset - 12 : floor;
      const top = Math.max(y, floor);
      const current = parseFloat(card.style.top);
      if (animate && Number.isFinite(current) && Math.abs(current - top) > 1) {
        gsap.to(card, { top, duration: 0.45, ease: "power3.out", overwrite: "auto" });
      } else if (!animate || !Number.isFinite(current)) {
        gsap.set(card, { top });
      }
      floor = top + card.offsetHeight + CARD_GAP;
    }
    layer.style.height = `${floor}px`;
    // The last card must be reachable by scrolling the page.
    if (spacerRef.current && pageRef.current) {
      const pageBottom = pageRef.current.offsetTop + pageRef.current.offsetHeight;
      spacerRef.current.style.height = `${Math.max(0, floor + offset - pageBottom)}px`;
    }
    placed.current = true;
  };

  // Lines: one per change, drawn in while open, drawn out once decided.
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const ids = new Set(enabled ? views.map((v) => v.id) : []);
    for (const [id, link] of links.current) {
      if (ids.has(id)) continue;
      link.path.remove();
      link.dot.remove();
      links.current.delete(id);
    }
    views.forEach((change, index) => {
      if (!ids.has(change.id)) return;
      let link = links.current.get(change.id);
      if (!link) {
        const path = document.createElementNS(SVG, "path");
        const dot = document.createElementNS(SVG, "circle");
        path.setAttribute("fill", "none");
        path.setAttribute("stroke-linecap", "round");
        dot.setAttribute("r", "3");
        svg.append(path, dot);
        link = { path, dot, p: 0, kind: change.kind };
        links.current.set(change.id, link);
      }
      link.kind = change.kind;
      const target = decisions?.[change.id] ? 0 : 1;
      if (prefersReducedMotion()) link.p = target;
      else if (link.p !== target)
        gsap.to(link, { p: target, duration: target ? 0.6 : 0.35, delay: target && !placed.current ? 0.5 + index * 0.08 : 0, ease: "power2.inOut", overwrite: true });
    });
  }, [enabled, views, decisions, svgRef]);

  // A new review starts from scratch.
  useEffect(() => {
    placed.current = false;
  }, [reviewId]);

  useLayoutEffect(() => {
    layout.current();
  });

  useEffect(() => {
    if (!enabled) return;
    const relayout = () => layout.current();
    const observer = new ResizeObserver(relayout);
    if (pageRef.current) observer.observe(pageRef.current);
    if (railViewRef.current) observer.observe(railViewRef.current);
    if (layerRef.current) for (const card of layerRef.current.children) observer.observe(card);
    void document.fonts?.ready.then(relayout);
    return () => observer.disconnect();
  }, [enabled, views, decisions, pageRef, railViewRef, layerRef]);

  // Every frame while reviewing: the card layer follows the page, the lines follow both.
  useEffect(() => {
    if (!enabled) {
      if (layerRef.current) layerRef.current.style.transform = "";
      return;
    }
    const tick = () => {
      const body = bodyRef.current, scroller = scrollerRef.current, view = railViewRef.current, layer = layerRef.current, page = pageRef.current;
      if (!body || !scroller || !view || !layer || !page) return;
      layer.style.transform = `translate3d(0, ${-scroller.scrollTop}px, 0)`;
      const b = body.getBoundingClientRect(), s = scroller.getBoundingClientRect(), v = view.getBoundingClientRect();
      const text = page.firstElementChild ?? page;
      const gutter = text.getBoundingClientRect().right - parseFloat(getComputedStyle(text).paddingRight || "0") + 14;
      for (const [id, link] of links.current) {
        const pin = scroller.querySelector(`[data-pin="${id}"]`) ?? scroller.querySelector(`[data-anchor="${id}"]`);
        const card = layer.querySelector(`[data-card="${id}"]`);
        if (!pin || !card || link.p <= 0.001) {
          link.path.style.visibility = link.dot.style.visibility = "hidden";
          continue;
        }
        const p = pin.getBoundingClientRect(), c = card.getBoundingClientRect();
        const sx = Math.max(p.right + 3, gutter) - b.left, sy = p.top + p.height / 2 - b.top;
        const ex = c.left - b.left, ey = c.top + 21 - b.top;
        const k = Math.max(16, (ex - sx) * 0.5);
        link.path.setAttribute("d", `M${sx},${sy} C${sx + k},${sy} ${ex - k},${ey} ${ex},${ey}`);
        link.dot.setAttribute("cx", `${sx}`);
        link.dot.setAttribute("cy", `${sy}`);
        const on = activeRef.current === id;
        const colors = KIND_COLORS[link.kind];
        link.path.setAttribute("stroke", on ? colors.solid : colors.line);
        link.path.setAttribute("stroke-width", on ? "2.2" : "1.4");
        link.dot.setAttribute("fill", colors.solid);
        link.dot.style.opacity = on ? "1" : "0.6";
        const visible = p.top > s.top + 4 && p.bottom < s.bottom - 4 && c.top > v.top - 10 && c.top < v.bottom - 20;
        const length = link.path.getTotalLength();
        link.path.style.strokeDasharray = `${length * link.p} ${length + 10}`;
        link.path.style.visibility = visible ? "visible" : "hidden";
        link.dot.style.visibility = visible && link.p > 0.05 ? "visible" : "hidden";
      }
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, [enabled, bodyRef, scrollerRef, railViewRef, layerRef, pageRef]);

  const relayout = useCallback(() => layout.current(), []);
  return { relayout };
}
