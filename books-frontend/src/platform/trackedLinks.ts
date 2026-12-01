/**
 * Admin client for tracked links (`/admin/links`). Kept out of the big app-config
 * store: links are a list with their own lifecycle, not a config document.
 */
import { backendFetch } from "./backend";
import type { TrackedLinkClickDetail } from "../core/analytics/clickContext";
import type { AdSpendEntry, AdSpendInput } from "../core/config/adSpend";
import type {
  LinkChannel,
  LinkCouponsResponse,
  TrackedLink,
  TrackedLinkCreateInput,
  TrackedLinkListResponse,
  TrackedLinkUpdateInput,
} from "../core/config/trackedLinks";
import type {
  AttributionModel,
  ChannelAudience,
  ChannelGroupBy,
  ChannelReport,
  ChannelWindow,
} from "../core/analytics/channels";

async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    return json.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

export async function loadTrackedLinks(): Promise<TrackedLinkListResponse> {
  const res = await backendFetch("/admin/links");
  if (!res.ok) throw new Error(await errorMessage(res, "Could not load the links."));
  return (await res.json()) as TrackedLinkListResponse;
}

export async function createTrackedLink(
  input: TrackedLinkCreateInput,
): Promise<{ link: TrackedLink; shortUrl: string }> {
  const res = await backendFetch("/admin/links", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not create the link."));
  return (await res.json()) as { link: TrackedLink; shortUrl: string };
}

export async function updateTrackedLink(slug: string, input: TrackedLinkUpdateInput): Promise<TrackedLink> {
  const res = await backendFetch(`/admin/links/${encodeURIComponent(slug)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not save the link."));
  return ((await res.json()) as { link: TrackedLink }).link;
}

export async function setTrackedLinkArchived(slug: string, archived: boolean): Promise<TrackedLink> {
  const res = await backendFetch(
    `/admin/links/${encodeURIComponent(slug)}/${archived ? "archive" : "restore"}`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(await errorMessage(res, "Could not change the link."));
  return ((await res.json()) as { link: TrackedLink }).link;
}

/** Download the link's QR code as a file (the request needs auth, so no plain <a href>). */
export async function downloadTrackedLinkQr(slug: string, format: "png" | "svg"): Promise<void> {
  const res = await backendFetch(`/admin/links/${encodeURIComponent(slug)}/qr?format=${format}`);
  if (!res.ok) throw new Error(await errorMessage(res, "Could not create the QR code."));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `qr-${slug}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** QR as an object URL for an inline preview. Caller revokes it. */
export async function trackedLinkQrPreview(slug: string): Promise<string> {
  const res = await backendFetch(`/admin/links/${encodeURIComponent(slug)}/qr?format=svg`);
  if (!res.ok) throw new Error(await errorMessage(res, "Could not create the QR code."));
  return URL.createObjectURL(await res.blob());
}

/** The Channels report (`/admin/analytics/channels`). */
export async function loadChannelReport(params: {
  from: number;
  to: number;
  model: AttributionModel;
  window: ChannelWindow;
  audience: ChannelAudience;
  groupBy: ChannelGroupBy;
  country: string | null;
}): Promise<ChannelReport> {
  const q = new URLSearchParams({
    from: String(params.from),
    to: String(params.to),
    model: params.model,
    window: String(params.window),
    audience: params.audience,
    groupBy: params.groupBy,
  });
  if (params.country) q.set("country", params.country);
  const res = await backendFetch(`/admin/analytics/channels?${q.toString()}`);
  if (!res.ok) throw new Error(await errorMessage(res, "Could not load the channels report."));
  return (await res.json()) as ChannelReport;
}

/** Who clicked one link over the last `days` days. */
export async function loadLinkClickDetail(slug: string, days = 30): Promise<TrackedLinkClickDetail> {
  const res = await backendFetch(`/admin/links/${encodeURIComponent(slug)}/clicks?days=${days}`);
  if (!res.ok) throw new Error(await errorMessage(res, "Could not load the click details."));
  return (await res.json()) as TrackedLinkClickDetail;
}

/** Save the admin-added channels (the whole list). */
export async function saveLinkChannels(channels: LinkChannel[]): Promise<LinkChannel[]> {
  const res = await backendFetch("/admin/link-channels", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channels }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not save the channels."));
  return ((await res.json()) as { channels: LinkChannel[] }).channels;
}

export async function loadAdSpend(): Promise<AdSpendEntry[]> {
  const res = await backendFetch("/admin/link-spend");
  if (!res.ok) throw new Error(await errorMessage(res, "Could not load ad spend."));
  return ((await res.json()) as { entries: AdSpendEntry[] }).entries;
}

export async function addAdSpend(input: AdSpendInput): Promise<AdSpendEntry> {
  const res = await backendFetch("/admin/link-spend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not save the spend."));
  return ((await res.json()) as { entry: AdSpendEntry }).entry;
}

export async function deleteAdSpend(id: string): Promise<void> {
  const res = await backendFetch(`/admin/link-spend/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not delete the entry."));
}

export async function loadLinkCoupons(slug: string): Promise<LinkCouponsResponse> {
  const res = await backendFetch(`/admin/links/${encodeURIComponent(slug)}/coupons`);
  if (!res.ok) throw new Error(await errorMessage(res, "Could not load coupons."));
  return (await res.json()) as LinkCouponsResponse;
}

export async function setLinkCoupon(slug: string, couponId: string | null): Promise<LinkCouponsResponse> {
  const res = await backendFetch(`/admin/links/${encodeURIComponent(slug)}/coupon`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ couponId }),
  });
  if (!res.ok) throw new Error(await errorMessage(res, "Could not change the coupon."));
  return (await res.json()) as LinkCouponsResponse;
}
