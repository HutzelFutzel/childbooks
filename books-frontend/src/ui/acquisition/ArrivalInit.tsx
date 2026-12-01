"use client";

/**
 * Site-wide arrival capture + coupon claim.
 *
 * Studio used to be the only place that parked `?qr=` / `?lt=` / UTMs and
 * offered them to the backend. A tracked QR's destination is any page, so a
 * poster that lands on `/` or `/pricing` never granted its coupon. Mounted
 * next to `AuthInit` in the root layout.
 *
 * Capture also still runs in `StudioApp`, on purpose: that effect strips the
 * query string, and child effects fire before this one. Parking there first
 * is what stops a `/studio?qr=` landing from losing the token.
 */
import { useEffect } from "react";
import {
  attachClickIdsIfConsented,
  captureArrival,
  claimPendingArrival,
  setArrivalStorageAllowed,
  stripArrivalSearchParams,
} from "../../platform/acquisition";
import { useAuthStore } from "../../state/authStore";
import { useConsentStore } from "../../state/consentStore";
import { notify } from "../lib/notify";

export function ArrivalInit() {
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const accessLevel = useAuthStore((s) => s.accessLevel);
  const marketingConsent = useConsentStore((s) => s.marketing);
  const analyticsConsent = useConsentStore((s) => s.analytics);
  const consentDecided = useConsentStore((s) => s.decided);

  useEffect(() => {
    if (window.location.pathname.startsWith("/internal/")) return;
    const consent = useConsentStore.getState();
    if (!captureArrival({ storage: consent.analytics || consent.marketing, marketing: consent.marketing })) return;
    const url = new URL(window.location.href);
    if (!stripArrivalSearchParams(url.searchParams)) return;
    const qs = url.searchParams.toString();
    window.history.replaceState(null, "", url.pathname + (qs ? `?${qs}` : "") + url.hash);
  }, []);

  // Arrivals are held in memory until analytics or marketing consent exists,
  // then written to the device; withdrawing consent removes them again.
  useEffect(() => {
    setArrivalStorageAllowed(analyticsConsent || marketingConsent, consentDecided);
  }, [analyticsConsent, marketingConsent, consentDecided]);

  // Ad click ids are held in memory until marketing consent exists; a visitor
  // who accepts the banner after landing still gets them attached.
  useEffect(() => {
    attachClickIdsIfConsented(marketingConsent);
  }, [marketingConsent]);

  useEffect(() => {
    if (window.location.pathname.startsWith("/internal/")) return;
    if (!uid || accessLevel !== "full") return;
    void claimPendingArrival(useConsentStore.getState().marketing).then((granted) => {
      const first = granted[0];
      if (!first) return;
      notify.success("A discount was added to your account", first.summary);
    });
  }, [uid, accessLevel]);

  return null;
}
