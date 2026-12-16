"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  Loader2,
  Lock,
  MapPin,
  Minus,
  Package,
  Plus,
  Rocket,
  ShieldCheck,
  Truck,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { bookProductForConfig, formatCapabilitiesForProject } from "../../core/book";
import { findPublicProductForSku } from "../../core/config/products";
import { allowedMarketsFor } from "../../core/config/productMath";
import {
  currencyForMarket,
  PROBE_STATE,
  STATE_CODE_REQUIRED,
  TAX_ID_LABEL,
  TAX_ID_REQUIRED,
} from "../../core/config/countries";
import { subdivisionsFor } from "../../core/config/subdivisions";
import { countryFlag, countryLabel } from "../../core/analytics/markets";
import {
  createDefaultVariantPolicy,
  CUSTOMER_VARIANT_AXES,
  NO_OPTION,
  normalizeVariantPolicy,
  simplifiedPrintVariant,
  variantMediaKey,
  variantOptionDef,
  variantOptionLabel,
  type VariantSelection,
} from "../../core/config/variants";
import { buildOrderDraft } from "../../core/fulfillment/draft";
import { bindingNoun } from "../../core/fulfillment";
import { bestAlternative, limitsOf, planPageCount } from "../../core/print/pageCountPlan";
import { insertSpreadProject } from "../../core/book/pageEdits";
import { PAGE_TEMPLATES, type PageTemplate } from "../../core/book/pageTemplates";
import { renderFingerprint } from "../../core/print/fingerprint";
import { interiorLeafPlan, physicalPageCount } from "../../core/print/pagePlan";
import { preflightInterior, preflightLanguages } from "../../core/print/preflight";
import type { AssembleRequest } from "../../platform/renders";
import { getCursor } from "../../core/versioning";
import { illustrationUnits } from "../../state/bookUnits";
import { unitIsDone } from "../../core/book/pageCompletion";
import { isNetworkError } from "../../core/errors";
import { FulfillmentError } from "../../core/fulfillment/errors";
import type {
  Recipient,
  ShippingMethod,
} from "../../core/fulfillment/types";
import { coverLinesOf } from "../../core/book/coverLines";
import { foilStampText } from "../../core/fulfillment/lulu/foilStamp";
import { phoneProblem, taxIdProblem } from "../../core/fulfillment/recipientFormat";
import { SpineStampFields, type SpineLines } from "./SpineStampFields";
import { BASE_VARIANT } from "../../core/fulfillment/lulu/products";
import { skuForVariant, variantFromSku } from "../../core/fulfillment/lulu/skuAxes";
import { COVER_BACK_ID, type BookDesign, type Project } from "../../core/types";
import { addressSummary, type SavedAddress } from "../../core/profile/types";
import { createFulfillment } from "../../platform/fulfillment";
import {
  CheckoutPriceChangedError,
  fetchPrintQuote,
  fetchShippingOptions,
  startOrderCheckout,
  type ShippingOptionQuote,
} from "../../platform/payments";
import { fromMinorUnits, type PrintQuoteView } from "../../core/billing/printQuote";
import { isDev } from "../../platform/runtime";
import { useAuthStore } from "../../state/authStore";
import { useProfileStore } from "../../state/profileStore";
import { bookSaveProblem, flushProjectSaves, useProjectsStore } from "../../state/projectsStore";
import { useAppConfigStore } from "../../state/appConfigStore";
import { useFormatsForConfigSize } from "../hooks/useOfferableFormats";
import { QuoteCouponField } from "./QuoteCouponField";
import { OfferPreviewNote } from "./OfferPreviewNote";
import { useShipCountry } from "../hooks/useShipCountry";
import { Button } from "../components/Button";
import { useBillingUiStore } from "../../state/billingUiStore";
import { useProductAccess } from "../hooks/useProductAccess";
import { readCheckoutDraft, writeCheckoutDraft } from "./checkoutDraft";
import { PageCountNotice } from "./PageCountNotice";
import { Card, CardBody, CardHeader, CardTitle } from "../components/Card";
import { Field, Input } from "../components/Input";
import { Select } from "../components/Select";
import { Toggle } from "../components/Toggle";
import { InfoHint } from "../components/InfoHint";
import { cn } from "../lib/cn";
import { notify } from "../lib/notify";
import { spring, springSoft } from "../lib/motion";
import { optionMediaKey, resolvedPhotosFor } from "../../core/config/catalogMedia";
import { AnimatedMoney, AnimatedSwap, Collapse, EASE_OUT } from "./CheckoutKit";
import { CheckoutCover, CoverStage, DrawnCheck, PricePulse, SectionNumeral, TearLine } from "./CheckoutDecor";
import { OptionVisual, type SwatchKind } from "./OptionTile";
import { insetPageText, type DesignPage } from "../design/designInit";
import { buildCoverPlan } from "../design/printTargets";
import type { BookBusy } from "../../core/guide/bookBusy";
import { useBookBusy } from "../../state/useBookBusy";
import { FormatPicker } from "./FormatPicker";
import { BindingOrderNote, PersonalisedGoodsNote, useEuConsumerRules } from "./ConsumerLawNotices";
import { useLegalT } from "../i18n/legalT";
import { checkoutT, useCheckoutT, type CheckoutT } from "../i18n/checkoutT";
import { VariantPicker } from "./VariantPicker";
import { OrderVersions, type VersionRow } from "./OrderVersions";
import {
  MAX_ORDER_VERSIONS,
  mergeVersions,
  withActive,
  type MergedVersion,
  type OrderVersion,
} from "./versionCart";
import {
  AddressSuggestion,
  addressSignature,
  suggestionKey,
  type AddressChoice,
  type EnteredAddress,
} from "./AddressSuggestion";
import { LazyPaymentPanel } from "./payment/LazyPaymentPanel";
import { usePaymentInProgress } from "./payment/beginPayment";
import { prefersReducedMotion } from "../lib/gsap";
import type { StripeCheckoutContact } from "@stripe/stripe-js";
import { cancelInAppCheckout, type InAppPayment } from "../../platform/payments";

type Phase = "form" | "rendering" | "submitting";

const MM_PER_IN = 25.4;

/** A delivery speed in the customer's language; the method id when the catalogue lacks it. */
function shippingLabel(tShip: CheckoutT<"shipping">, method: ShippingMethod): string {
  const key = `option.${method}`;
  return tShip.has(key) ? tShip(key as never) : method;
}

/** A binding's noun ("hardcover") in the customer's language. */
function bindingLabelFor(tBinding: CheckoutT<"binding">, binding: string): string {
  const key = `${binding}.noun`;
  return tBinding.has(key) ? tBinding(key as never) : bindingNoun(binding as Parameters<typeof bindingNoun>[0]);
}

/** A variant option's name ("Matte", "Navy") in the customer's language. */
function optionLabelFor(
  tVariant: CheckoutT<"variant">,
  axis: Parameters<typeof variantOptionLabel>[0],
  value: string,
): string {
  const key = `option.${axis}.${value}.label`;
  return tVariant.has(key) ? tVariant(key as never) : variantOptionLabel(axis, value);
}

/** `busyReason` in the customer's language: what is still being drawn. */
function busyText(busy: BookBusy, t: CheckoutT<"order">): string {
  if (!busy.busy) return "";
  const names = busy.items.map((item) =>
    item.kind === "page"
      ? t("busy.page", { n: item.page })
      : item.kind === "cover"
        ? item.id === COVER_BACK_ID
          ? t("busy.backCover")
          : t("busy.frontCover")
        : item.kind === "plan"
          ? t("busy.plan")
          : (item.name ?? t("busy.picture")),
  );
  const shown =
    names.length > 3
      ? t("busy.pictures", { count: names.length })
      : new Intl.ListFormat(t.locale, { type: "conjunction" }).format(names);
  return t("busy.reason", { what: shown });
}

// In dev, seed the form with a real Lulu-priceable address so the live quote
// fires and the order can be placed without typing. Empty in production.
const DEV_PREFILL = isDev()
  ? {
      name: "David Sperber",
      phone: "+1 669 677 0452",
      line1: "1850 Sand Hill Road",
      line2: "18",
      city: "Palo Alto",
      region: "CA",
      postal: "94304",
      country: "US",
    }
  : null;

/** Pages that make sense at the END of the book, where a spare page costs nothing. */
const BACK_PAGE_TEMPLATES = PAGE_TEMPLATES.filter((t) => t.position === "back");

export function OrderCheckout({
  onBack,
  project,
  pages,
  design,
  onBusyChange,
}: {
  onBack: () => void;
  project: Project;
  pages: DesignPage[];
  design: BookDesign;
  /**
   * Told when the order starts and stops being prepared for payment, so the
   * surrounding stage (`CheckoutStage`) can hold its Back button and format
   * switch still while the customer is on their way to Stripe.
   */
  onBusyChange?: (busy: boolean) => void;
}) {
  const provider = useMemo(() => createFulfillment(), []);
  const email = useAuthStore((s) => s.user?.email ?? "");
  const openPlans = useBillingUiStore((s) => s.openPlans);

  // The book's SIZE is fixed by the design (every illustration was generated at
  // its aspect). The BINDING isn't: the formats below all print the same pages at
  // the same trim, so it's chosen here, where the final page count — the thing
  // that decides which bindings can even take this book — is known.
  // The destination, hoisted above the format hooks because it now FEEDS them:
  // which bindings exist is a question about where the book is going, so the
  // country has to be known before the format list can be built. It stays part
  // of the address block in the form below.
  //
  // Seeded from the visitor's location only as a guess. Where the buyer sits
  // and where a gift is sent are different countries often enough that the
  // guess must never survive contact with a real address.
  const { country: geoCountry, setCountry: rememberCountry } = useShipCountry();
  const { t: legalT } = useLegalT();
  const t = useCheckoutT("order");
  const tShip = useCheckoutT("shipping");
  const tBinding = useCheckoutT("binding");
  const tVariant = useCheckoutT("variant");
  // What was typed here earlier in this visit, kept when checkout was left (`checkoutDraft.ts`).
  const [draft] = useState(() => readCheckoutDraft(project.id));
  const [country, setCountry] = useState(draft?.country ?? DEV_PREFILL?.country ?? "");
  // EU consumer-law notes follow the shipping destination (and EU mode).
  const euRules = useEuConsumerRules(country);
  const { formats, offerable: offerableCatalog } = useFormatsForConfigSize(
    project.config,
    country,
  );
  const designFormat = bookProductForConfig(project.config);
  const updateConfig = useProjectsStore((s) => s.updateConfig);
  const product = useMemo(
    () => formats.find((f) => f.sku === project.config.productSku) ?? designFormat,
    [formats, project.config.productSku, designFormat],
  );

  // Subscription access gate. The backend is the authoritative check at
  // checkout; this mirrors it so we can disable ordering + explain why up front.
  const publicProducts = useAppConfigStore((s) => s.products.products);
  const catalogMedia = useAppConfigStore((s) => s.catalogMedia);
  // The open markets bound the country picker. Empty until the snapshot lands,
  // which is the right way round — offering a country we don't ship to sends
  // the customer down a path checkout refuses.
  const registry = useAppConfigStore((s) => s.markets);
  const marketsLoaded = useAppConfigStore((s) => s.marketsLoaded);
  const pricingSettings = useAppConfigStore((s) => s.pricingSettings);
  const catalogProduct = useMemo(
    () => findPublicProductForSku(publicProducts, product.sku),
    [publicProducts, product.sku],
  );

  const variantPolicy = useMemo(
    () =>
      normalizeVariantPolicy(
        catalogProduct?.variants ?? createDefaultVariantPolicy(),
        catalogProduct?.defaultVariant ?? variantFromSku(product.sku) ?? BASE_VARIANT,
      ),
    [catalogProduct, product.sku],
  );
  const defaultVariant = useMemo(
    () =>
      simplifiedPrintVariant(
        variantPolicy,
        catalogProduct?.defaultVariant ?? variantFromSku(product.sku) ?? BASE_VARIANT,
      ) ?? BASE_VARIANT,
    [variantPolicy, catalogProduct, product.sku],
  );
  const [variant, setVariant] = useState<VariantSelection>(defaultVariant);
  // The last linen and foil the customer picked, so trying another binding and
  // coming back to the linen hardcover doesn't lose their colours.
  const [clothChoice, setClothChoice] = useState<Pick<VariantSelection, "linen" | "foil"> | null>(null);
  // Changing the binding can change which finishes and cloths exist. Preserve
  // the visible choices while re-applying the fixed picture-book interior spec.
  //
  // Except straight after another version of the order was loaded into the
  // pickers: that version's own choices are what should come up once its
  // binding is in, not the last ones made on a different version.
  const pendingLoad = useRef<{ sku: string; variant: VariantSelection } | null>(null);
  useEffect(() => {
    const load = pendingLoad.current;
    if (load && load.sku !== product.sku) return; // its binding isn't in yet
    pendingLoad.current = null;
    setVariant(
      (prev) =>
        simplifiedPrintVariant(
          variantPolicy,
          load ? load.variant : { ...defaultVariant, finish: prev.finish, ...clothChoice },
        ) ?? defaultVariant,
    );
    // product.sku is read for the pending load only; variantPolicy follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantPolicy, defaultVariant, clothChoice]);
  const spineDefaults = useMemo<SpineLines>(() => {
    const lines = coverLinesOf(project);
    return { title: lines.title, author: lines.author };
  }, [project]);
  // Null until the customer edits the spine: until then it follows the book.
  const [spineEdit, setSpineEdit] = useState<SpineLines | null>(null);
  const spineLines = spineEdit ?? spineDefaults;
  const chooseVariant = (next: VariantSelection) => {
    const chosen = simplifiedPrintVariant(variantPolicy, next) ?? defaultVariant;
    if (chosen.linen !== NO_OPTION) setClothChoice({ linen: chosen.linen, foil: chosen.foil });
    setVariant(chosen);
  };

  const printSku = useMemo(
    () => skuForVariant(product.sku, variant) ?? product.sku,
    [product.sku, variant],
  );
  // Whether this customer's plan may order a catalog entry. One rule for the
  // version being edited and every other version on the order.
  const accessFor = useProductAccess();
  const accessGate = useMemo(() => accessFor(catalogProduct), [accessFor, catalogProduct]);

  const savedAddresses = useProfileStore((s) => s.addresses);
  const addressesLoading = useProfileStore((s) => s.loading);
  const preferredAddress = useProfileStore((s) => s.preferredAddress);
  const upsertAddress = useProfileStore((s) => s.upsertAddress);

  // The PHYSICAL page count, not the number of design pages. A double-page
  // spread is one design page but two printed leaves, and a pagination filler
  // is a printed leaf with no design page at all — counting editor pages
  // priced books by a number the interior PDF never had.
  const doc = useMemo(
    () => (project.screenplay ? getCursor(project.screenplay).content : null),
    [project.screenplay],
  );
  const contentPages = useMemo(() => physicalPageCount(doc), [doc]);
  // Printed length = the story rounded up to what this binding takes (sheet
  // size and minimum). Blank pages make up the difference; it is only ever a
  // book longer than the binding holds that can't be ordered as is.
  const pageLimits = useMemo(() => limitsOf(product, catalogProduct), [product, catalogProduct]);
  const pagePlan = useMemo(() => planPageCount(contentPages, pageLimits), [contentPages, pageLimits]);
  const pageCount = pagePlan.printed;
  const incompleteUnits = useMemo(
    () => illustrationUnits(project).filter((unit) => !unitIsDone(project, unit)).length,
    [project],
  );

  // Placement problems the editor can't show, because it has no idea where the
  // knife lands or where the binding curves. Advisory: the margins are comfort,
  // not a cliff, and a deliberate bleed-to-edge word shouldn't block a sale.
  const preflight = useMemo(
    () =>
      preflightInterior({
        plan: interiorLeafPlan(doc),
        design,
        caps: formatCapabilitiesForProject(project),
        hasArtwork: (pageId) => {
          if (pages.find((p) => p.id === pageId)?.blobId) return true;
          const unit = illustrationUnits(project).find((item) => item.id === pageId);
          return unit ? unitIsDone(project, unit) : false;
        },
        labelFor: (pageId) => pages.find((p) => p.id === pageId)?.label ?? t("aPage"),
      }).concat(preflightLanguages(project, (pageId) => pages.find((p) => p.id === pageId)?.label ?? t("aPage"))),
    [doc, design, project, pages, t],
  );

  // Order limits for this format. The admin catalog is authoritative when set;
  // otherwise we fall back to the provider catalog's own page limits. The
  // backend re-checks these at checkout — this just fails fast with a clear
  // message instead of after the (slow) print-file render.
  const maxCopies = catalogProduct?.conditions.copies.max ?? Number.POSITIVE_INFINITY;

  // ---- The versions on this order ------------------------------------------
  // The pickers edit ONE version (the format in the project config, `variant`
  // and `copies`). Any others the customer added sit in `otherVersions`, and
  // `activeSlot` is where the one being edited belongs among them, so the list
  // keeps its order while they move between versions.
  const [copies, setCopies] = useState(draft?.copies ?? 1);
  const [otherVersions, setOtherVersions] = useState<OrderVersion[]>([]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [activeId, setActiveId] = useState("v0");
  const versionSeq = useRef(0);
  const nextVersionId = () => `v${++versionSeq.current}`;

  /** Label, files and limits of one version, worked out the way checkout will. */
  const describeVersion = (v: OrderVersion) => {
    const format = formats.find((f) => f.sku === v.productSku);
    const entry = findPublicProductForSku(publicProducts, v.productSku);
    const plan = format ? planPageCount(contentPages, limitsOf(format, entry)) : null;
    const linen = v.variant.linen !== NO_OPTION ? variantOptionDef("linen", v.variant.linen) : undefined;
    const label = [
      format ? bindingLabelFor(tBinding, format.binding) : t("unavailableBinding"),
      optionLabelFor(tVariant, "finish", v.variant.finish),
      linen ? t("linenColor", { color: optionLabelFor(tVariant, "linen", v.variant.linen) }) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      ...v,
      format,
      entry,
      label,
      printSku: skuForVariant(v.productSku, v.variant) ?? v.productSku,
      pages: plan?.printed ?? 0,
      tooLong: plan?.status === "too-long",
      maxCopies: entry?.conditions.copies.max ?? Number.POSITIVE_INFINITY,
    };
  };
  const activeVersion = useMemo<OrderVersion>(
    () => ({ id: activeId, productSku: product.sku, variant, copies }),
    [activeId, product.sku, variant, copies],
  );
  const versions = useMemo(
    () => withActive(otherVersions, activeVersion, activeSlot).map(describeVersion),
    // describeVersion reads only the inputs listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [otherVersions, activeVersion, activeSlot, formats, publicProducts, contentPages, t, tBinding, tVariant],
  );
  // Any version with a foiled spine takes the spine lines (the others ignore
  // them), so they're asked while one is on the order, not only while it's in
  // the pickers.
  const spineFoil =
    variant.foil !== NO_OPTION
      ? variant.foil
      : (otherVersions.find((v) => v.variant.foil !== NO_OPTION)?.variant.foil ?? NO_OPTION);
  const foilStamp = useMemo(
    () => (spineFoil !== NO_OPTION ? foilStampText(spineLines) : null),
    [spineFoil, spineLines],
  );
  // What is sent: the same print SKU twice is one version, as the server takes it.
  const orderItems = useMemo<MergedVersion[]>(
    () => mergeVersions(versions.filter((v) => v.format)),
    [versions],
  );
  const mixedOrder = orderItems.length > 1;
  const totalCopies = versions.reduce((sum, v) => sum + v.copies, 0);
  const otherCopies = totalCopies - copies;
  // Printed and shipped as one job, so the strictest product sets the order's ceiling.
  const orderCopyCap = Math.min(...versions.map((v) => v.maxCopies));
  const activeMaxCopies = Math.max(1, Math.min(maxCopies, orderCopyCap - otherCopies));
  // The order as the price, delivery and checkout endpoints take it.
  const orderKey = JSON.stringify(
    mixedOrder
      ? orderItems.map(({ productSku, variant: v, copies: c }) => [productSku, v, c])
      : [product.sku, variant, totalCopies],
  );
  const orderRequest = useMemo(
    () =>
      mixedOrder
        ? {
            productSku: orderItems[0].productSku,
            variant: orderItems[0].variant,
            copies: totalCopies,
            items: orderItems.map(({ productSku, variant: v, copies: c }) => ({ productSku, variant: v, copies: c })),
          }
        : { productSku: product.sku, variant, copies: totalCopies },
    // orderKey covers every input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orderKey],
  );

  // The page count the endpoints are sent. One version: its printed length, as
  // always. Several: the book's own length, which each binding then rounds up
  // its own way — rounding it for one binding first could round it twice.
  const orderPageCount = mixedOrder ? contentPages : pageCount;

  /** Put another version into the pickers, keeping the list's order. */
  function loadVersion(v: OrderVersion) {
    setActiveId(v.id);
    setCopies(v.copies);
    if (v.variant.linen !== NO_OPTION) setClothChoice({ linen: v.variant.linen, foil: v.variant.foil });
    if (v.productSku === product.sku) {
      setVariant(v.variant);
    } else {
      pendingLoad.current = { sku: v.productSku, variant: v.variant };
      void updateConfig({ productSku: v.productSku });
    }
  }

  function editVersion(id: string) {
    const index = versions.findIndex((v) => v.id === id);
    const target = versions[index];
    if (!target || target.id === activeId || !target.format) return;
    const list = withActive(otherVersions, activeVersion, activeSlot);
    setOtherVersions(list.filter((v) => v.id !== id));
    setActiveSlot(index);
    loadVersion(target);
  }

  function removeVersion(id: string) {
    const list = withActive(otherVersions, activeVersion, activeSlot);
    if (list.length < 2) return;
    if (id !== activeId) {
      const index = list.findIndex((v) => v.id === id);
      setOtherVersions(otherVersions.filter((v) => v.id !== id));
      if (index < activeSlot) setActiveSlot((s) => s - 1);
      return;
    }
    // Removing the one being edited: its neighbour takes its place in the pickers.
    const rest = list.filter((v) => v.id !== id);
    const nextIndex = Math.min(activeSlot, rest.length - 1);
    const next = rest[nextIndex];
    setOtherVersions(rest.filter((v) => v.id !== next.id));
    setActiveSlot(nextIndex);
    loadVersion(next);
  }

  function setVersionCopies(id: string, n: number) {
    if (id === activeId) {
      setCopies(n);
      return;
    }
    setOtherVersions((list) => list.map((v) => (v.id === id ? { ...v, copies: Math.max(1, n) } : v)));
  }

  /**
   * Keep what's in the pickers as a version of the order and start another —
   * on a different binding that takes this book where there is one, since that
   * is what a second version is usually for.
   */
  function addVersion() {
    const list = withActive(otherVersions, activeVersion, activeSlot);
    if (list.length >= MAX_ORDER_VERSIONS || totalCopies >= orderCopyCap) return;
    setOtherVersions(list);
    setActiveSlot(list.length);
    setActiveId(nextVersionId());
    setCopies(1);
    const used = new Set(list.map((v) => v.productSku));
    const nextFormat = formats.find(
      (f) =>
        !used.has(f.sku) &&
        planPageCount(contentPages, limitsOf(f, findPublicProductForSku(publicProducts, f.sku))).status !== "too-long",
    );
    if (nextFormat) void updateConfig({ productSku: nextFormat.sku });
  }

  const versionRows: VersionRow[] = versions.map((v) => {
    const active = v.id === activeId;
    const duplicate = versions.find((o) => o.id !== v.id && o.format && o.printSku === v.printSku);
    const problem = !v.format
      ? t("version.unavailable")
      : v.tooLong
        ? t("version.tooLong")
        : !accessFor(v.entry).ok
          ? t("version.needsMembership")
          : null;
    return {
      id: v.id,
      label: v.label,
      copies: v.copies,
      active,
      maxCopies: active ? activeMaxCopies : Math.min(v.maxCopies, orderCopyCap - (totalCopies - v.copies)),
      problem,
      note: duplicate ? t("version.duplicate") : null,
      editable: Boolean(v.format),
    };
  });
  const addBlockedReason =
    versions.length >= MAX_ORDER_VERSIONS
      ? t("version.maxVersions", { count: MAX_ORDER_VERSIONS })
      : Number.isFinite(orderCopyCap) && totalCopies >= orderCopyCap
        ? t("version.maxBooks", { count: orderCopyCap })
        : null;
  // The other versions' problems, for the gate below. The one in the pickers is
  // checked by the existing rules, which already word its problems.
  const otherVersionProblem = (() => {
    const index = versionRows.findIndex((r) => !r.active && r.problem);
    return index < 0 ? null : t("version.problem", {
          n: index + 1,
          label: versionRows[index].label,
          problem: versionRows[index].problem,
        });
  })();

  // Countries this product can actually be shipped to, from the same function
  // the server enforces with — so the picker can't offer a destination checkout
  // will refuse.
  //
  // There is deliberately no hardcoded fallback list. The old one offered
  // France, Spain, Italy and the Netherlands — markets nobody had opened — so a
  // customer could pick a destination the server would then refuse. Until the
  // registry and the catalog have both loaded the picker is simply empty.
  const countryOptions = useMemo(() => {
    if (!catalogProduct) return [];
    return allowedMarketsFor(registry, catalogProduct.shipping.destinations).map((value) => ({
      value,
      label: `${countryFlag(value)} ${countryLabel(value)}`,
    }));
  }, [catalogProduct, registry]);

  const [phase, setPhase] = useState<Phase>("form");
  // In-app payment: the open pay step, and the order it was opened for. Any
  // change to what is being bought or where it goes closes it again (the
  // session was made for the old values), and the buyer continues afresh.
  const inAppSwitch = useAppConfigStore((s) => s.inAppPayment);
  const [payStep, setPayStep] = useState<{ payment: InAppPayment; signature: string } | null>(null);
  // The server answered with Stripe's page although the switch is on (e.g. its
  // key went missing): the next click goes there, so it must say "buy now" again.
  const [hostedFallback, setHostedFallback] = useState(false);
  const [status, setStatus] = useState("");
  const fingerprint = useMemo(() => renderFingerprint(project, design), [project, design]);

  const [name, setName] = useState(draft?.name ?? DEV_PREFILL?.name ?? "");
  const [contactEmail, setContactEmail] = useState(draft?.contactEmail || email);
  const [phone, setPhone] = useState(draft?.phone ?? DEV_PREFILL?.phone ?? "");
  const [line1, setLine1] = useState(draft?.line1 ?? DEV_PREFILL?.line1 ?? "");
  const [line2, setLine2] = useState(draft?.line2 ?? DEV_PREFILL?.line2 ?? "");
  const [city, setCity] = useState(draft?.city ?? DEV_PREFILL?.city ?? "");
  const [region, setRegion] = useState(draft?.region ?? DEV_PREFILL?.region ?? "");
  const [postal, setPostal] = useState(draft?.postal ?? DEV_PREFILL?.postal ?? "");
  // The recipient's own tax id, for the handful of customs regimes that demand
  // one. Collected HERE because it is the last cheap moment: the provider only
  // rejects a missing one when the print job is created, which is after the
  // customer has been charged.
  const [taxId, setTaxId] = useState(draft?.taxId ?? "");
  const [formatTouched, setFormatTouched] = useState({ phone: false, taxId: false });
  // Presses of the pay button that the address held up: from the first on, its
  // empty fields say so, and every press takes the customer to the first one.
  const [addressAttempts, setAddressAttempts] = useState(0);
  const addressFormRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (addressAttempts === 0) return;
    const field = addressFormRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    field?.scrollIntoView({ block: "center" });
    field?.focus({ preventScroll: true });
  }, [addressAttempts]);
  // Corrected to something this destination actually offers as soon as the
  // catalog and the country are both known. A fixed default was wrong for most
  // countries — the printer runs a different set of services in each — and the
  // customer only found out when the first quote failed.
  const [shipping, setShipping] = useState<ShippingMethod>(draft?.shipping ?? "Budget");
  // The code the customer asked us to try. It is only ever a REQUEST: it goes to
  // the server with the quote, and whether it applied — and for how much — is
  // whatever the quote says. Nothing about a discount is worked out here.
  // A ref plus a counter, rather than state, so that dropping a rejected code
  // doesn't itself trigger a second quote.
  const codeRef = useRef("");
  const [codeVersion, setCodeVersion] = useState(0);
  // Why the last code didn't apply, as the server worded it.
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  // Bumped when the customer leaves, or the dialog unmounts. Starting checkout
  // is a chain of awaits that ends in a redirect to payment; without this,
  // pressing Back part-way through still carried on and sent them to Stripe from
  // a screen they had already left.
  const runRef = useRef(0);
  useEffect(
    () => () => {
      runRef.current += 1;
    },
    [],
  );
  const [checkOpen, setCheckOpen] = useState(false);
  const [showLine2, setShowLine2] = useState(Boolean(draft?.line2 || DEV_PREFILL?.line2));
  const [showOptionalRegion, setShowOptionalRegion] = useState(false);

  // Saved-address book: "" means a new/unsaved address is being entered.
  const [selectedAddressId, setSelectedAddressId] = useState(draft?.selectedAddressId ?? "");
  // The saved entry a carrier-corrected address came from. Taking the carrier's
  // version detaches from the selection (like typing would), but saving it should
  // still REPLACE the entry it corrects — otherwise the address book fills with
  // a near-duplicate and the wrong original stays the default.
  const [correctedFromId, setCorrectedFromId] = useState("");
  const [saveForNextTime, setSaveForNextTime] = useState(draft?.saveForNextTime ?? true);
  // Admins only. Hiding it is cosmetic: the server checks the caller again.
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const [testOrderChosen, setTestOrderChosen] = useState(false);
  const testOrder = isAdmin && testOrderChosen;
  // Prefill from the user's preferred address once per dialog open, so returning
  // customers don't retype. Skipped in dev (the DEV_PREFILL already fills it).
  // A kept draft is what the customer chose; the saved address does not replace it.
  const prefilledRef = useRef(Boolean(draft));

  const [quote, setQuote] = useState<PrintQuoteView | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteRetry, setQuoteRetry] = useState(0);
  // The address the current quote was made FOR. A carrier verdict is only a
  // verdict on that exact address; once a field changes it describes something
  // else, and offering its "correction" would overwrite what was just typed.
  const [quotedFor, setQuotedFor] = useState("");
  // Everything that can change the price, as it was when the current quote was
  // asked for. A quote is only the price for exactly these inputs.
  const [quotedPriceFor, setQuotedPriceFor] = useState("");
  const quoteSeq = useRef(0);
  // Every offered speed priced for the entered address, and the inputs it was
  // priced for. The picker waits for this rather than showing the published
  // table, which is an estimate and can sit a few cents off the charge.
  const [liveRates, setLiveRates] = useState<{
    sig: string;
    currency: string;
    byMethod: Map<ShippingMethod, ShippingOptionQuote>;
  } | null>(null);
  const ratesSeq = useRef(0);

  // The code box only exists while there's a quote, and takes what it knew with it
  // when it goes — otherwise a code typed for an address that stopped quoting would
  // silently ride along on the next one.
  const hasQuote = quote != null;
  useEffect(() => {
    if (hasQuote) return;
    codeRef.current = "";
    setCodeMessage(null);
  }, [hasQuote]);

  // Which address the customer settled on when the carrier suggested a different
  // one. `"unreviewed"` blocks payment: an unanswered address question is how an
  // order ends up held at the printer with the money already taken. The key is
  // the suggestion itself, so editing the address asks again rather than carrying
  // an answer over to a different question.
  //
  // The decision is tied to the suggestion AND to the address it was made about,
  // not the suggestion alone: the carrier often repeats the same correction for
  // a different address (it only changes the field that differs), so a "keep
  // mine" answered for one street used to carry over to the next one typed.
  const [decision, setDecision] = useState<{
    choice: "suggested" | "entered";
    /** The suggestion + address that was answered. */
    key: string;
    /** The address as it stood after answering (differs from the key's when taking the carrier's). */
    afterSig: string;
  } | null>(null);

  const enteredAddress: EnteredAddress = { line1, line2, city, region, postal, country };
  const addressSig = addressSignature(enteredAddress);

  // What this customer is billed in: the destination's own currency where the
  // catalog supports it, the base currency otherwise. Derived from the country
  // rather than fixed at USD, which is what it used to be — a German customer
  // was charged a dollar amount for a book priced in euros, and every market
  // opened after the first inherited the same mismatch. The server recomputes
  // this from the same function, so the preview and the charge can't disagree.
  const currency = useMemo(
    () => currencyForMarket(country, pricingSettings.currencies, pricingSettings.baseCurrency),
    [country, pricingSettings],
  );

  // A destination we don't sell to — a saved address from before a market was
  // opened elsewhere or withdrawn here. Told plainly rather than corrected: this
  // used to silently rewrite the country to the first one on offer, so a
  // customer with a Tokyo address on file would have their order quietly turned
  // into an Australian one. Only meaningful once the picker has something in it;
  // an empty one means the registry and catalog are still loading, which is not
  // the same as a refusal.
  //
  // The country stays in the picker as a disabled entry, so what the customer
  // reads is what checkout will actually be asked for.
  const unserviced =
    countryOptions.length > 0 && Boolean(country) && !countryOptions.some((o) => o.value === country);
  const countrySelectOptions = useMemo(
    () =>
      unserviced
        ? [
            ...countryOptions,
            { value: country, label: `${countryFlag(country)} ${countryLabel(country)}`, disabled: true },
          ]
        : countryOptions,
    [countryOptions, country, unserviced],
  );

  // The speeds this destination actually offers, with how long each takes and
  // what it costs.
  //
  // Driven by the published rate rows, which are the same rows the server
  // resolves the order against — so the picker can't offer a speed checkout
  // would refuse. It used to list whatever the product had enabled regardless
  // of country, and since the printer runs a different set of services in each,
  // most of those entries were fiction until the quote came back.
  const tableChoices = useMemo(() => {
    const labels = new Map(
      (catalogProduct?.shipping.methods ?? []).map((m) => [m.method, m.label || shippingLabel(tShip, m.method)]),
    );
    const rows = (catalogProduct?.shipping.rates ?? []).filter(
      (r) => r.country === country && r.available,
    );
    return rows
      .map((row) => {
        const terms = row.charged[currency];
        return {
          value: row.method,
          label: labels.get(row.method) ?? shippingLabel(tShip, row.method),
          // Absent when the route was never measured. The order still prices —
          // checkout live-quotes it — so the option is offered without a
          // number rather than withheld.
          price: terms ? terms.base + terms.perCopy * totalCopies : null,
          transit: transitLabel(tShip, row.transitDaysMin, row.transitDaysMax),
          days: row.transitDaysMax ?? row.transitDaysMin ?? null,
        };
      })
      .sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  }, [catalogProduct, country, currency, totalCopies, tShip]);

  // Extra fields this destination's carrier demands. Both are hard refusals at
  // the provider rather than style notes, so they're required, not advisory.
  const destination = country.trim().toUpperCase();
  const regionRequired = STATE_CODE_REQUIRED.has(destination);
  const taxIdRequired = TAX_ID_REQUIRED.has(destination);
  const taxIdLabel = TAX_ID_LABEL[destination] ?? t("taxIdFallback");
  // A blank first entry when the field is required: preselecting a state the
  // customer never chose is how a parcel goes to the wrong one.
  //
  // A stored value the list doesn't contain is shown as a disabled entry rather
  // than dropped, for the same reason the country picker does it — an address
  // saved as "California" before this was a picker would otherwise display
  // "Select a state" while still holding a value the carrier rejects.
  const regionOptions = useMemo(() => {
    const subs = subdivisionsFor(destination);
    if (subs.length === 0) return [];
    const known = subs.some((s) => s.code === region);
    return [
      { value: "", label: t("region.select") },
      ...subs.map((s) => ({ value: s.code, label: `${s.name} (${s.code})` })),
      ...(region && !known ? [{ value: region, label: t("region.unrecognized", { region }), disabled: true }] : []),
    ];
  }, [destination, region, t]);
  const regionUnrecognised =
    regionOptions.length > 0 && Boolean(region) && !subdivisionsFor(destination).some((s) => s.code === region);
  // Asked up front only where the carrier needs it (or we can offer a verified
  // list). Elsewhere — Germany, France, the UK — it's an unfamiliar box that
  // nobody needs to fill, so it sits behind a link. A value that's already there
  // keeps the field visible: a hidden value would be sent without being seen.
  const showRegion =
    regionRequired || regionOptions.length > 0 || region.trim() !== "" || showOptionalRegion;
  const quoteIsCurrent = quote != null && quotedFor === addressSig;
  // Whether the quote on screen is the price for what is in the form RIGHT NOW.
  // Only then may it be shown as the total or paid; while it isn't, the dialog is
  // waiting for the server and says so.
  const priceSig = JSON.stringify([
    orderKey,
    orderPageCount,
    shipping,
    country,
    line1.trim(),
    line2.trim(),
    city.trim(),
    region.trim(),
    postal.trim(),
    codeVersion,
  ]);
  const priceIsCurrent = quote != null && quotedPriceFor === priceSig;
  const validation = quoteIsCurrent ? (quote?.addressValidation ?? null) : null;
  const pendingSuggestion = suggestionKey(validation);
  const pendingKey = pendingSuggestion ? `${pendingSuggestion}|${addressSig}` : "";
  // Answered already, for THIS address. Adopting the carrier's version rewrites
  // the form, which makes the quote stale and sends the corrected address back to
  // the carrier — and the carrier does not always agree with its own output
  // ("Rd" vs "Road", "#18" vs "Apt 18", ZIP+4 added or dropped). Keyed on the
  // suggestion alone, that second, different answer counted as a new question and
  // the customer was asked to choose all over again. The address they answered
  // about is the one in the form, so that is what the answer is tied to.
  const answeredForThisAddress = decision != null && decision.afterSig === addressSig;
  const addressChoiceForSuggestion: AddressChoice = !pendingKey
    ? "unreviewed"
    : decision?.key === pendingKey || answeredForThisAddress
      ? (decision?.choice ?? "unreviewed")
      : "unreviewed";
  // The customer took the carrier's version, and this is it. A further remark from
  // the carrier about its own correction is shown as a note, never as a question —
  // except when it can't validate the address at all, which still has to be fixed.
  const adoptedCarrierAddress = decision?.choice === "suggested" && decision.afterSig === addressSig;
  const showSuggestionCard =
    validation != null && (validation.severity === "error" || !adoptedCarrierAddress);
  // What to record on the order: the answer to a suggestion still on screen, or
  // — once the carrier's version has been adopted and there is nothing left to
  // suggest — the fact that this address IS the carrier's.
  const recordedAddressChoice: "suggested" | "entered" | undefined = pendingKey
    ? addressChoiceForSuggestion === "unreviewed"
      ? undefined
      : addressChoiceForSuggestion
    : decision?.choice === "suggested" && decision.afterSig === addressSig
      ? "suggested"
      : undefined;
  // Two reasons to hold checkout, and only two. An unanswered suggestion, and an
  // address the provider says it cannot validate at all — it would refuse the
  // print job, so letting the payment through would strand it. Everything else
  // (a note about what got tidied up) is information, not a blocker.
  const addressUnverifiable = validation?.severity === "error";
  const addressNeedsReview =
    addressUnverifiable ||
    Boolean(validation?.suggested && addressChoiceForSuggestion === "unreviewed");

  const applyAddressChoice = (next: EnteredAddress) => {
    setLine1(next.line1);
    setLine2(next.line2);
    setCity(next.city);
    setRegion(next.region);
    setPostal(next.postal);
    setCountry(next.country);
    // Adopting the carrier's version detaches from the saved entry it came from,
    // exactly as typing would — but remembers which one, so saving replaces it.
    if (selectedAddressId) setCorrectedFromId(selectedAddressId);
    setSelectedAddressId("");
    setDecision({ choice: "suggested", key: pendingKey, afterSig: addressSignature(next) });
  };

  const keepEnteredAddress = () => {
    setDecision({ choice: "entered", key: pendingKey, afterSig: addressSig });
  };

  // Enough of a destination to ask the provider for a price. The provider needs
  // a city + postcode, and a state in the countries that mandate one — quoting
  // without it validates a different address than the order would ship to. An
  // unserviced country is not asked about at all: the server would refuse it,
  // and a refusal in the price box says less than the notice under the picker.
  const canQuote = Boolean(
    city.trim() &&
      postal.trim() &&
      country &&
      !unserviced &&
      !regionUnrecognised &&
      (!regionRequired || region.trim()),
  );

  // Price every speed the picker offers, for this destination, in one call —
  // so the rows show what the order will cost rather than the table estimate.
  // Only what moves a shipping price is in the signature: country, state,
  // postcode and the parcel. Editing the street or the city doesn't re-ask (the
  // city is still sent, it just never changes the answer); the full quote
  // re-runs on those anyway, because that's where the address is checked.
  const offeredMethods = useMemo(() => tableChoices.map((o) => o.value), [tableChoices]);
  const ratesSig = JSON.stringify([
    orderKey,
    orderPageCount,
    country,
    region.trim(),
    postal.trim().toUpperCase(),
    offeredMethods,
  ]);
  const ratesCurrent = liveRates != null && liveRates.sig === ratesSig;
  const [ratesFailedFor, setRatesFailedFor] = useState("");
  useEffect(() => {
    const seq = ++ratesSeq.current;
    if (!canQuote || offeredMethods.length === 0) return;
    const sigAtRequest = ratesSig;
    const t = setTimeout(async () => {
      try {
        const res = await fetchShippingOptions({
          ...orderRequest,
          pageCount: orderPageCount,
          methods: offeredMethods,
          destinationCountry: country,
          city,
          state: region,
          postalCode: postal,
        });
        if (seq !== ratesSeq.current) return;
        setLiveRates({
          sig: sigAtRequest,
          currency: res.currency,
          byMethod: new Map(res.options.map((o) => [o.method, o])),
        });
      } catch {
        // The rows fall back to the published estimate; the full quote still
        // prices (and the selected row shows) the real number.
        if (seq === ratesSeq.current) setRatesFailedFor(sigAtRequest);
      }
    }, 500);
    return () => clearTimeout(t);
    // ratesSig covers every input that changes the answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratesSig, canQuote]);
  const ratesLoading = canQuote && !ratesCurrent && ratesFailedFor !== ratesSig;

  // The table rows, with each price replaced by the live one once it's in.
  // Before there's an address to price there is nothing live to show, so the
  // published per-country rate stands in.
  const shippingChoices = useMemo(() => {
    const live = ratesCurrent && liveRates.currency === currency ? liveRates.byMethod : null;
    return tableChoices
      .map((option) => {
        const rate = live?.get(option.value);
        if (rate?.available === false) {
          return { ...option, price: null, loading: false, unavailable: rate.message };
        }
        if (rate?.available === true) {
          return { ...option, price: fromMinorUnits(rate.shippingMinor, currency), loading: false, unavailable: null };
        }
        return { ...option, loading: ratesLoading, unavailable: null };
      })
      .sort(
        (a, b) =>
          Number(a.unavailable != null) - Number(b.unavailable != null) ||
          (a.price ?? Infinity) - (b.price ?? Infinity),
      );
  }, [tableChoices, liveRates, ratesCurrent, ratesLoading, currency]);
  const availableChoices = useMemo(
    () => shippingChoices.filter((o) => o.unavailable == null),
    [shippingChoices],
  );

  useEffect(() => {
    setContactEmail((e) => e || email);
  }, [email]);

  // Fill an empty country once, from the geo hint if we have one and otherwise
  // from the only market on offer.
  //
  // It starts empty rather than at "US", which is what it used to be: a German
  // customer opened checkout already set to the United States, saw US shipping
  // speeds and US prices, and had to notice and correct it. Filling it from a
  // guess is only safe because it is the EMPTY case — a saved address or
  // anything the customer typed is left alone.
  useEffect(() => {
    if (country) return;
    const seed = geoCountry || (countryOptions.length === 1 ? countryOptions[0].value : "");
    if (seed) setCountry(seed);
  }, [country, geoCountry, countryOptions]);

  // Keep the selection inside what this destination offers. Runs on every
  // country change, not just on open: the previous speed may not exist there,
  // and leaving it selected quotes a combination the server refuses.
  useEffect(() => {
    if (availableChoices.length === 0) return;
    if (!availableChoices.some((o) => o.value === shipping)) {
      setShipping(availableChoices[0].value);
    }
  }, [availableChoices, shipping]);

  // Same rule one level up, for the BINDING. A destination can remove a whole
  // format — the printer doesn't bind every one in every facility — and the
  // picker below simply stops listing it. Without this the config would keep
  // pointing at a format nobody can see, quoting a book this country can't
  // receive, so the selection is moved to a sibling at the same trim instead.
  //
  // Deliberately not run while the list is empty: that's the catalog still
  // loading, not a destination that refuses everything.
  useEffect(() => {
    if (formats.length === 0) return;
    if (!formats.some((f) => f.sku === project.config.productSku)) {
      void updateConfig({ productSku: formats[0].sku });
    }
  }, [formats, project.config.productSku, updateConfig]);

  useEffect(() => {
    writeCheckoutDraft(project.id, {
      country,
      name,
      contactEmail,
      phone,
      line1,
      line2,
      city,
      region,
      postal,
      taxId,
      shipping,
      copies,
      selectedAddressId,
      saveForNextTime,
    });
  }, [project.id, country, name, contactEmail, phone, line1, line2, city, region, postal, taxId, shipping, copies, selectedAddressId, saveForNextTime]);

  // Editing any address field detaches from the picked saved address, so saving
  // creates a new entry instead of silently overwriting the selected one.
  const editAddr = (setter: (value: string) => void, value: string) => {
    setter(value);
    setSelectedAddressId("");
    setCorrectedFromId("");
  };

  const applyAddress = (a: SavedAddress) => {
    setSelectedAddressId(a.id);
    setCorrectedFromId("");
    setName(a.recipientName);
    setPhone(a.phone);
    if (a.email) setContactEmail(a.email);
    setLine1(a.line1);
    setLine2(a.line2);
    setCity(a.city);
    setRegion(a.region);
    setPostal(a.postal);
    // Empty rather than "US" when the saved entry has no country: the seeding
    // effect then fills it from the geo hint, which is a better guess than a
    // fixed default and is the same one the customer saw before opening this.
    setCountry(a.country || "");
  };

  // Prefill from the preferred saved address once.
  useEffect(() => {
    if (prefilledRef.current || DEV_PREFILL) return;
    const preferred = preferredAddress();
    if (preferred) {
      prefilledRef.current = true;
      applyAddress(preferred);
    }
    // Depend on the address count so prefill still fires if the saved addresses
    // finish loading after checkout mounted. The ref guards against re-running
    // on every keystroke. applyAddress/preferredAddress are intentionally omitted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedAddresses.length]);

  // Live shipping/price quote (no print files needed) whenever the inputs change.
  // Held until there's enough of a destination address for the provider to price.
  useEffect(() => {
    const seq = ++quoteSeq.current;
    if (!canQuote) {
      setQuoting(false);
      setQuote(null);
      setQuoteError(null);
      return;
    }
    setQuoting(true);
    const sigAtRequest = addressSignature({ line1, line2, city, region, postal, country });
    const priceSigAtRequest = priceSig;
    const t = setTimeout(async () => {
      try {
        // The server's quote: books, shipping, every discount and the tax, as
        // integers that add up. It is shown as it is and charged by its id, so
        // this is — to the cent — what Stripe will take.
        const priced = await fetchPrintQuote({
          ...orderRequest,
          pageCount: orderPageCount,
          couponCode: codeRef.current || undefined,
          shippingMethod: shipping,
          destinationCountry: country,
          line1,
          // Not price-affecting, but the carrier validates it — quoting without
          // it would clear an address the order isn't going to ship to.
          line2,
          city,
          state: region,
          postalCode: postal,
        });
        if (seq !== quoteSeq.current) return;
        setQuote(priced);
        setQuotedFor(sigAtRequest);
        setQuotedPriceFor(priceSigAtRequest);
        setQuoteError(null);
        // A code the server didn't apply is dropped here, so it is neither
        // re-sent with every later quote nor counted against the guessing limit.
        setCodeMessage(priced.couponRejection?.message ?? null);
        if (!priced.discount?.code) codeRef.current = "";
        else codeRef.current = priced.discount.code;
      } catch (err) {
        if (seq === quoteSeq.current) {
          setQuote(null);
          // Surface the real reason (the backend returns actionable messages
          // like "This product isn't available." or "Currency … isn't
          // supported."). Only fall back to a generic hint when there's none.
          const tq = checkoutT("order");
          setQuoteError(
            err instanceof FulfillmentError && err.kind === "auth"
              ? tq("quoteAuthError")
              : isNetworkError(err)
                ? tq("quoteNetworkError")
                : (err instanceof Error && err.message) || tq("quoteError"),
          );
        }
      } finally {
        if (seq === quoteSeq.current) setQuoting(false);
      }
    }, 500);
    return () => clearTimeout(t);
  }, [
    orderRequest,
    country,
    line1,
    line2,
    city,
    region,
    postal,
    shipping,
    canQuote,
    orderPageCount,
    quoteRetry,
    codeVersion,
  ]);

  function recipient(): Recipient {
    return {
      name: name.trim(),
      email: contactEmail.trim() || undefined,
      phoneNumber: phone.trim() || undefined,
      address: {
        line1: line1.trim(),
        line2: line2.trim() || undefined,
        townOrCity: city.trim(),
        stateOrCounty: region.trim() || undefined,
        postalOrZipCode: postal.trim(),
        countryCode: country,
        taxId: taxId.trim() || undefined,
      },
    };
  }

  // Format requirements (page count + copies) checked up front so a book that
  // can't be printed in this format never renders → uploads → fails at Stripe.
  //
  // The binding is picked in this dialog, so a length the chosen one won't take
  // is a nudge towards a sibling that will — not the dead end it used to be,
  // when the only cure was going back to the design flow and changing format
  // there (which meant re-picking the size too).
  const alternative = useMemo(
    () =>
      bestAlternative(
        contentPages,
        product.sku,
        formats.map((f) => ({
          sku: f.sku,
          label: bindingLabelFor(tBinding, f.binding),
          limits: limitsOf(f, offerableCatalog.get(f.sku)),
        })),
      ),
    [formats, product.sku, offerableCatalog, contentPages, tBinding],
  );

  const requirementError = useMemo(() => {
    if (incompleteUnits > 0) {
      return t("requirement.noPictures", { count: incompleteUnits });
    }
    // Too short is never an error — blank pages are added. Only a book longer
    // than the binding holds can't be printed as chosen.
    if (pagePlan.status === "too-long") {
      const binding = bindingLabelFor(tBinding, product.binding);
      return alternative
        ? t("requirement.tooLongSwitch", { binding, alternative: alternative.label })
        : t("requirement.tooLong", { binding });
    }
    if (copies > maxCopies) {
      return t("maxCopies", { count: maxCopies });
    }
    if (otherVersionProblem) return otherVersionProblem;
    if (totalCopies > orderCopyCap) {
      return t("requirement.maxBooks", { count: orderCopyCap });
    }
    return null;
  }, [
    t,
    tBinding,
    incompleteUnits,
    pagePlan.status,
    copies,
    maxCopies,
    product.binding,
    alternative,
    otherVersionProblem,
    totalCopies,
    orderCopyCap,
  ]);

  // Checked as typed but only SHOWN once the field is left (or a saved address
  // filled it), so nobody is told their number is too short while typing it.
  const phoneError = phone.trim() ? phoneProblem(phone) : null;
  const taxIdError = taxIdRequired ? taxIdProblem(destination, taxId) : null;
  const phoneShown = formatTouched.phone || Boolean(selectedAddressId);
  const taxIdShown = formatTouched.taxId;
  const formatError = phoneError ? t("checkPhone") : taxIdError ? t("checkTaxId", { label: taxIdLabel }) : null;

  const addressComplete = Boolean(
    name.trim() &&
      phone.trim() &&
      !formatError &&
      line1.trim() &&
      city.trim() &&
      postal.trim() &&
      country &&
      (!regionRequired || region.trim()) &&
      (!taxIdRequired || taxId.trim()) &&
      totalCopies >= 1,
  );
  // What prints is the saved book: a picture that is still being drawn would print as it was.
  const drawing = useBookBusy(project);
  const canOrder =
    !drawing.busy &&
    marketsLoaded &&
    countryOptions.some((option) => option.value === country) &&
    availableChoices.some((option) => option.value === shipping) &&
    quote != null &&
    quoteIsCurrent &&
    priceIsCurrent &&
    !quoting &&
    !quoteError &&
    addressComplete &&
    !unserviced &&
    !regionUnrecognised &&
    !requirementError &&
    !addressNeedsReview;

  // Held up by the address fields alone: the pay button stays pressable and shows
  // which ones, instead of sitting there disabled.
  const addressFixable =
    !canOrder &&
    !drawing.busy &&
    marketsLoaded &&
    !requirementError &&
    totalCopies >= 1 &&
    (!addressComplete || unserviced || regionUnrecognised);
  const missing = (value: string, message: string) =>
    addressAttempts > 0 && !value.trim() ? message : undefined;

  const checkoutBlockReason = drawing.busy
    ? busyText(drawing, t)
    : !accessGate.ok
    ? t("block.membership")
    : requirementError
      ? requirementError
      : !marketsLoaded
        ? t("block.loadingDestinations")
        : unserviced
          ? t("block.chooseServiced")
          : regionUnrecognised
            ? t("block.chooseRegion")
            : formatError
              ? formatError
              : !addressComplete
              ? t("errorIncomplete")
              : shippingChoices.length === 0
                ? t("block.noMethod")
                : addressUnverifiable
                  ? t("block.correctAddress")
                  : addressNeedsReview
                    ? t("block.reviewSuggestion")
                    : quoting
                      ? t("block.updatingTotal")
                      : quoteError
                        ? quoteError
                        : !quote
                          ? t("block.addCityPostal")
                          : null;

  // What the customer will be charged is `quote.lines.totalMinor` and nothing the
  // browser works out: no discount subtraction, no tax estimate, no rounding here.
  // Converted to major units only to be formatted.
  const locale = typeof navigator === "undefined" ? "en" : navigator.language;

  // Preflight items the app can repair itself: layout-owned or reader-placed text
  // sitting outside the safe area. A gutter-crossing line or a page with no art
  // can't be fixed by nudging, so those stay as information.
  const unsafeFixable = useMemo(
    () =>
      preflight
        .filter((issue) => issue.code === "text-outside-safe-area")
        .map((issue) => issue.pageId)
        .filter((id) => {
          const page = pages.find((p) => p.id === id);
          const stored = design.pages[id];
          return Boolean(page && stored && insetPageText(page, stored, true) !== stored);
        }),
    [preflight, pages, design],
  );

  function moveTextInward() {
    // Read from the live project, not this render's snapshot: an edit saved a
    // moment ago must not be overwritten by the older design held here.
    void useProjectsStore.getState().patchCurrent((live) => {
      if (live.id !== project.id || !live.design) return live;
      const nextPages = { ...live.design.pages };
      let changed = false;
      for (const id of unsafeFixable) {
        const page = pages.find((p) => p.id === id);
        const stored = nextPages[id];
        if (!page || !stored) continue;
        const fixed = insetPageText(page, stored, true);
        if (fixed !== stored) {
          nextPages[id] = fixed;
          changed = true;
        }
      }
      return changed ? { ...live, design: { ...live.design, pages: nextPages } } : live;
    });
  }

  // Put a spare page to use. Only end-of-book templates are offered here: a page
  // at the front would swap which margin of every later page is the binding side.
  // It goes in through the project store, like "Move text inward" above, rather
  // than the editor's undo stack, which isn't open at checkout.
  function useSparePage(template: PageTemplate) {
    void useProjectsStore.getState().patchCurrent((live) => {
      if (live.id !== project.id || !live.screenplay) return live;
      const end = getCursor(live.screenplay).content.spreads.length;
      return insertSpreadProject(live, end, { text: template.text }).project;
    });
  }

  function leave() {
    runRef.current += 1;
    setPhase("form");
    onBack();
  }

  /**
   * What the server renders for this order, if it hasn't already: the interior
   * and a wraparound cover for every version's binding and length. Nothing is
   * rendered here — a book that isn't rendered yet is paid for straight away
   * and rendered after payment, from a copy taken at checkout.
   *
   * One interior serves every version: it is assembled at the shortest
   * version's length and topped up with blank pages for the longer ones
   * (`functions/src/checkoutFiles.ts`). With one version that is simply its own.
   */
  async function printDocuments(): Promise<AssembleRequest[]> {
    const targets = mixedOrder
      ? orderItems.map((item) => ({
          printSku: item.printSku,
          pages: versions.find((v) => v.printSku === item.printSku)?.pages ?? pageCount,
        }))
      : [{ printSku, pages: pageCount }];
    const covers = await Promise.all(
      targets.map(async (t): Promise<AssembleRequest> => {
        const dims = await provider.getCoverDimensionsMm(t.printSku, t.pages);
        // The panels are the book's own trim plus its outer bleed; the spine is
        // whatever the provider's cover width leaves between them. Same split
        // the renderer draws to, so the artwork lands where the fold is cut.
        const { panelWidthIn, flapWidthIn } = buildCoverPlan(project, pages, undefined, {
          coverHeightIn: dims.heightMm / MM_PER_IN,
        });
        return {
          kind: "cover",
          sku: t.printSku,
          padToPages: t.pages,
          cover: {
            widthIn: dims.widthMm / MM_PER_IN,
            heightIn: dims.heightMm / MM_PER_IN,
            panelWidthIn,
            ...(flapWidthIn > 0 ? { flapWidthIn } : {}),
          },
        };
      }),
    );
    return [{ kind: "interior", padToPages: Math.min(...targets.map((t) => t.pages)) }, ...covers];
  }

  async function beginRender() {
    if (requirementError) {
      notify.error(requirementError);
      return;
    }
    if (!accessGate.ok) {
      notify.error(t("errorSubscription"));
      return;
    }
    if (addressFixable) {
      setFormatTouched({ phone: true, taxId: true });
      setAddressAttempts((n) => n + 1);
      return;
    }
    if (addressUnverifiable) {
      notify.error(t("errorAddressUnverified"));
      return;
    }
    if (addressNeedsReview) {
      notify.error(t("errorAddressUnreviewed"));
      return;
    }
    if (!canOrder) {
      notify.error(checkoutBlockReason ?? t("block.reviewDetails"));
      return;
    }
    const run = ++runRef.current;
    const live = () => runRef.current === run;
    try {
      setPhase("rendering");
      setStatus(t("status.saving"));
      // What prints is the SAVED book, so the last edit has to be on disk
      // before checkout copies it.
      await flushProjectSaves();
      if (!live()) return;
      // A save that is failing (or frozen by another device) would make the server
      // find a different book and refuse with "still saving" however often they retry.
      const unsaved = bookSaveProblem(project.id);
      if (unsaved) throw new Error(unsaved);
      const documents = await printDocuments();
      if (!live()) return;
      await placeOrder(run, documents);
    } catch (err) {
      // They left; an error about a screen they've closed is just noise.
      if (!live()) return;
      setPhase("form");
      notify.error(err);
    }
  }

  async function placeOrder(run: number, documents: AssembleRequest[]) {
    try {
      // Nothing is charged without a quote the customer was shown.
      if (!quote || !priceIsCurrent) throw new Error(t("errorPriceNotReady"));
      setPhase("submitting");
      setStatus(testOrder ? t("status.placingTest") : t("statusRedirecting"));
      const draft = buildOrderDraft({
        product: mixedOrder ? (versions.find((v) => v.printSku === orderItems[0].printSku)?.format ?? product) : product,
        copies: totalCopies,
        recipient: recipient(),
        shippingMethod: shipping,
        // No blobs: the print files are assembled server-side and found by
        // fingerprint (or rendered after payment from `documents`).
        pageCount: orderPageCount,
        destinationCountry: country,
        currency,
        merchantReference: project.id,
      });
      // Remember this address for faster reordering (deduped; first one becomes
      // the default). Best-effort — done before the redirect so it isn't lost.
      if (saveForNextTime) {
        void upsertAddress({
          id: selectedAddressId || correctedFromId || undefined,
          label: city.trim() || name.trim() || t("addressLabelFallback"),
          recipientName: name.trim(),
          phone: phone.trim(),
          email: contactEmail.trim(),
          line1: line1.trim(),
          line2: line2.trim(),
          city: city.trim(),
          region: region.trim(),
          postal: postal.trim(),
          country,
        });
      }
      // Payment-gated: the backend prices the order, checks the print files if
      // they exist, and opens a Stripe Checkout Session. The print order is
      // placed only AFTER Stripe confirms payment (via webhook). Redirect to Stripe.
      // Send the SAME (normalized) page count the price preview used so the
      // charge matches what the customer was quoted.
      const signature = orderSignature;
      const start = await startOrderCheckout({
        draft,
        pageCount: orderPageCount,
        variant: orderRequest.variant,
        items: mixedOrder ? orderRequest.items : undefined,
        fingerprint,
        documents,
        addressConfirmed:
          !validation?.suggested || addressChoiceForSuggestion !== "unreviewed",
        addressChoice: recordedAddressChoice,
        // The quote being paid — and the code it applied, which is part of what
        // it was made for. The server charges THIS quote and refuses it if the
        // order no longer matches.
        quoteId: quote.quoteId,
        couponCode: quote.discount?.code ?? undefined,
        foilStamp: foilStamp ?? undefined,
        testOrder: testOrder || undefined,
      });
      if (runRef.current !== run) return;
      if (start.inApp) {
        setPayStep({ payment: start.inApp, signature });
        setPhase("form");
        requestAnimationFrame(() =>
          document
            .getElementById("order-payment-section")
            ?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" }),
        );
        return;
      }
      if (inAppFlow) {
        // We promised a pay step and got Stripe's page: don't send them off
        // behind a "continue" button. Say "buy now" and let them click again.
        setHostedFallback(true);
        setPhase("form");
        notify.info(t("hostedFallback"));
        return;
      }
      // A test order comes back with the confirmation page instead of Stripe's.
      window.location.href = start.url;
    } catch (err) {
      if (runRef.current !== run) return;
      setPhase("form");
      if (err instanceof CheckoutPriceChangedError) {
        // The price the customer approved no longer holds (expired, or something
        // under it moved). Fetch the new one and make them look at it: paying a
        // number they haven't seen is the one thing this dialog must never do.
        setQuoteRetry((n) => n + 1);
        notify.error(err);
        return;
      }
      notify.error(err);
    }
  }

  const busy = phase === "rendering" || phase === "submitting";
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  // In-app payment applies to real orders only; a test order never charges.
  const inAppFlow = inAppSwitch && !testOrder && !hostedFallback;
  // What the open pay step was made for: the quote (book, copies, shipping,
  // destination, code) and who receives it. Anything else changing is cosmetic.
  const orderSignature = JSON.stringify([
    quote?.quoteId ?? null,
    name.trim(),
    contactEmail.trim(),
    phone.trim(),
    line1.trim(),
    line2.trim(),
    city.trim(),
    region.trim(),
    postal.trim(),
    country,
    taxId.trim(),
  ]);
  const paying = usePaymentInProgress((s) => s.paying);
  // An edit replaces the pay step. The admin switch going off doesn't: an open
  // step is a session already made, and its buyer may be mid-payment.
  useEffect(() => {
    if (payStep && !paying && payStep.signature !== orderSignature) setPayStep(null);
  }, [payStep, orderSignature, paying]);
  // A pay step that closes (back, an edit, a newer one, leaving the dialog)
  // ends its session, so continuing again isn't refused as a double click.
  // Paying never runs this: success leaves the page for the return URL.
  useEffect(() => {
    if (!payStep) return;
    const payment = payStep.payment;
    return () => void cancelInAppCheckout(payment);
  }, [payStep]);
  const deliveryContact: StripeCheckoutContact = {
    name: name.trim() || null,
    address: {
      country,
      line1: line1.trim() || null,
      line2: line2.trim() || null,
      city: city.trim() || null,
      postal_code: postal.trim() || null,
      state: region.trim() || null,
    },
  };
  const scrollToPayStep = () =>
    document
      .getElementById("order-payment-section")
      ?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  // § 312j(3) BGB: the button that leads to the binding, paid order says so
  // ("zahlungspflichtig bestellen" / "Buy now"), in the buyer's language.
  const buyNowLabel = legalT("checkout.legal.buyNow");
  const continueLabel = legalT("checkout.legal.continueToPayment");
  const checkoutCtaLabel =
    phase === "rendering"
      ? t("cta.preparing")
      : phase === "submitting"
        ? testOrder
          ? t("status.placingTest")
          : t("cta.opening")
        : addressUnverifiable
          ? t("checkAddress")
          : addressNeedsReview
            ? t("confirmAddress")
            : testOrder
              ? t("cta.placeTest")
              : inAppFlow
                ? continueLabel
                : buyNowLabel;
  const bindingLabel = bindingLabelFor(tBinding, product.binding);
  const quoteCurrency = quote?.lines.currency || currency;

  // ---- The overview: what's settled and what's left, in the customer's words ----
  const reduceMotion = useReducedMotion();
  const bookDone = !requirementError && accessGate.ok && !drawing.busy;
  const addressDone = addressComplete && !unserviced && !regionUnrecognised && !addressNeedsReview;
  const speedDone = availableChoices.some((o) => o.value === shipping);
  const priceDone = quote != null && quoteIsCurrent && priceIsCurrent && !quoting && !quoteError;
  const deliveryDone = addressDone && speedDone;
  const ready = canOrder && accessGate.ok;
  const checklist = [
    { id: "book", label: "Book options", done: bookDone },
    { id: "address", label: "Delivery address", done: addressDone },
    { id: "speed", label: "Delivery speed", done: speedDone },
    { id: "price", label: "Price confirmed", done: priceDone },
  ];
  const remaining = checklist.filter((item) => !item.done);
  const steps: CheckoutStep[] = [
    { id: "order-book-section", label: t("steps.book"), done: bookDone },
    { id: "order-delivery-section", label: t("steps.delivery"), done: deliveryDone },
    { id: payStep ? "order-payment-section" : "order-summary", label: t("steps.payment"), done: false, ready },
  ];
  const scrollToStep = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

  const finishDef = variantOptionDef("finish", variant.finish);
  const linenDef = variant.linen !== NO_OPTION ? variantOptionDef("linen", variant.linen) : undefined;
  const foilDef = variant.foil !== NO_OPTION ? variantOptionDef("foil", variant.foil) : undefined;
  const specRows: SpecRowData[] = [
    {
      key: "binding",
      label: t("spec.binding"),
      value: bindingLabel,
      photos: resolvedPhotosFor(catalogMedia, optionMediaKey("binding", product.binding)),
      kind: "plain",
    },
    {
      key: "finish",
      label: variant.linen !== NO_OPTION ? t("spec.jacketFinish") : t("spec.coverFinish"),
      value: optionLabelFor(tVariant, "finish", variant.finish),
      photos: resolvedPhotosFor(catalogMedia, variantMediaKey("finish", variant.finish)),
      swatch: finishDef?.swatch,
      kind: variant.finish === "gloss" ? "gloss" : variant.finish === "matte" ? "matte" : "plain",
    },
    ...(linenDef
      ? [
          {
            key: "linen",
            label: t("spec.cloth"),
            value: t("linenColor", { color: optionLabelFor(tVariant, "linen", variant.linen) }),
            photos: resolvedPhotosFor(catalogMedia, variantMediaKey("linen", variant.linen)),
            swatch: linenDef.swatch,
            kind: "cloth" as SwatchKind,
          },
        ]
      : []),
    ...(foilDef
      ? [
          {
            key: "foil",
            label: t("spec.spineFoil"),
            value: foilStamp
              ? t("spec.foilWithText", {
                  foil: optionLabelFor(tVariant, "foil", variant.foil),
                  text: [foilStamp.title, foilStamp.author].filter(Boolean).join(" · "),
                })
              : t("spec.plainSpine", { foil: optionLabelFor(tVariant, "foil", variant.foil) }),
            photos: resolvedPhotosFor(catalogMedia, variantMediaKey("foil", variant.foil)),
            swatch: foilDef.swatch,
            kind: "foil" as SwatchKind,
          },
        ]
      : []),
  ];
  // Each printed SKU in the customer's words, for the price lines of a mixed quote.
  const versionLabels = new Map(versions.map((v) => [v.printSku, v.label]));
  const bookSummary = [
    bindingLabel,
    optionLabelFor(tVariant, "finish", variant.finish),
    linenDef ? t("linenColor", { color: optionLabelFor(tVariant, "linen", variant.linen) }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const deliverySummary = deliveryDone
    ? `${city.trim()}, ${country} · ${shippingChoices.find((o) => o.value === shipping)?.label ?? ""}`
    : "";
  // The two choices worth flagging on the delivery speeds: cheapest and fastest.
  const pricedSpeeds = availableChoices.filter((o) => o.price != null && !o.loading);
  const cheapestSpeed = pricedSpeeds.length > 1 ? pricedSpeeds[0].value : null;
  const timedSpeeds = availableChoices.filter((o) => o.days != null);
  const fastestSpeed =
    timedSpeeds.length > 1
      ? timedSpeeds.reduce((best, o) => ((o.days as number) < (best.days as number) ? o : best)).value
      : null;

  return (
    <div className="min-h-full">
      <CheckoutSteps steps={steps} onJump={scrollToStep} />

      <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:pb-12">
        <AnimatePresence initial={false}>
          {drawing.busy && (
            <Collapse key="drawing">
              <div
                role="status"
                aria-live="polite"
                className="mb-6 flex items-start gap-2 rounded-2xl border border-accent-200 bg-accent-50 px-3.5 py-3 text-sm text-accent-800"
              >
                <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none" />
                <span>{t("busy.onHold", { reason: busyText(drawing, t) })}</span>
              </div>
            </Collapse>
          )}
        </AnimatePresence>

        <motion.div
          initial={{ y: 90, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ ...springSoft, delay: 0.3 }}
          className="fixed inset-x-4 bottom-4 z-30 rounded-2xl border border-ink-200 bg-white/90 p-2.5 shadow-lifted backdrop-blur-xl lg:hidden"
        >
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1 pl-1">
              <p className="text-xs font-medium text-ink-500">{totalLabel(quote, t)}</p>
              <p className="truncate text-sm font-bold text-ink-900">
                {quote && quoteIsCurrent && priceIsCurrent && !drawing.busy ? (
                  <AnimatedMoney value={fromMinorUnits(quote.lines.totalMinor, quoteCurrency)} currency={quoteCurrency} />
                ) : (
                  checkoutBlockReason
                )}
              </p>
            </div>
            <Button
              onClick={() => (payStep ? scrollToPayStep() : void beginRender())}
              loading={busy}
              disabled={busy || !(canOrder || addressFixable) || !accessGate.ok}
              leftIcon={ready && !busy ? <Lock className="size-4" /> : undefined}
            >
              {checkoutCtaLabel}
            </Button>
          </div>
        </motion.div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            {/* Everything the customer can change, locked as one while the print
                files are being prepared. Editing mid-render used to leave the
                order being placed out of step with the form on screen: the
                payment step runs from the values the render started with. */}
            <fieldset disabled={busy || paying} className="m-0 min-w-0 space-y-6 border-0 p-0">
              <legend className="sr-only">{t("orderDetails")}</legend>

              {/* ---- 1 · Your book ------------------------------------------- */}
              <div data-reveal>
              <Card id="order-book-section" className="scroll-mt-20 rounded-3xl">
              <CardBody className="p-5 sm:p-6">
              <section className="[&>*+*]:mt-5" aria-labelledby="order-book-heading">
                <SectionHeading
                  id="order-book-heading"
                  n={1}
                  title={t("steps.book")}
                  hint={t("section.bookHint")}
                  done={bookDone}
                  summary={
                    mixedOrder ? t("summary.versionsBooks", { versions: versions.length, books: totalCopies }) : bookSummary
                  }
                />

                {/* Subscription gate — this product is restricted to certain plans. */}
                <AnimatePresence initial={false}>
                  {!accessGate.ok && (
                    <Collapse key="gate" stacked>
                      <div className="flex items-start gap-2 rounded-xl border border-accent-200 bg-accent-50 px-3.5 py-3 text-sm text-accent-800">
                        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                        <span className="flex min-w-0 flex-1 flex-col items-start gap-2">
                          <span>
                            {accessGate.mode === "subscribersOnly" ? t("gateAnyPlan") : t("gateSelectPlans")}
                          </span>
                          <Button size="sm" variant="secondary" onClick={openPlans}>
                            {t("seePlans")}
                          </Button>
                        </span>
                      </div>
                    </Collapse>
                  )}
                </AnimatePresence>

                {/* Format requirement gate — the book doesn't fit this product yet.
                    (Too-long is explained by the binding notice below, with its fix.) */}
                <AnimatePresence initial={false}>
                  {requirementError && pagePlan.status !== "too-long" && (
                    <Collapse key="requirement" stacked>
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-xl border border-danger-200 bg-danger-50 px-3.5 py-3 text-sm text-danger-700"
                      >
                        <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                        <span className="flex min-w-0 flex-1 flex-col items-start gap-2">
                          <span>{requirementError}</span>
                          {incompleteUnits > 0 && (
                            <Button size="sm" variant="secondary" onClick={onBack}>
                              {t("backToBook")}
                            </Button>
                          )}
                        </span>
                      </div>
                    </Collapse>
                  )}
                </AnimatePresence>

                {/* WHAT to make, before WHERE to send it. None of it touches the
                    designed pages — that's why these are asked here and not back
                    in the design flow. */}
                <FormatPicker
                  formats={formats}
                  catalog={offerableCatalog}
                  value={product.sku}
                  onChange={(sku) => void updateConfig({ productSku: sku })}
                  contentPages={contentPages}
                  currency={currency}
                  locale={locale}
                  quiet
                />

                {/* Whenever blank pages get added: a quiet note for a page or two,
                    a warning when it's mostly padding or too long. */}
                <AnimatePresence initial={false}>
                  {pagePlan.status !== "exact" && (
                    <Collapse key="page-count" stacked>
                      <PageCountNotice
                        plan={pagePlan}
                        binding={bindingLabel}
                        alternative={alternative}
                        onSwitch={(sku) => void updateConfig({ productSku: sku })}
                        spareTemplates={BACK_PAGE_TEMPLATES}
                        onUseSpare={useSparePage}
                        onEditInStudio={leave}
                      />
                    </Collapse>
                  )}
                </AnimatePresence>

                <VariantPicker
                  policy={variantPolicy}
                  value={variant}
                  onChange={chooseVariant}
                  currency={currency}
                  locale={locale}
                  pages={pageCount}
                  visibleAxes={CUSTOMER_VARIANT_AXES}
                  quiet
                />

                <AnimatePresence initial={false}>
                  {spineFoil !== NO_OPTION && (
                    <Collapse key="spine" stacked>
                      <SpineStampFields
                        value={spineLines}
                        defaults={spineDefaults}
                        foilLabel={optionLabelFor(tVariant, "foil", spineFoil)}
                        onChange={(next) =>
                          setSpineEdit(
                            next.title === spineDefaults.title && next.author === spineDefaults.author
                              ? null
                              : next,
                          )
                        }
                      />
                    </Collapse>
                  )}
                </AnimatePresence>

                <div>
                  <p className="text-sm font-semibold text-ink-800" id="copies-label">
                    {versions.length > 1 ? t("copiesOfVersion") : t("field.copies")}
                  </p>
                  <div
                    role="group"
                    aria-labelledby="copies-label"
                    className="mt-2 inline-flex items-center rounded-2xl bg-white p-1 shadow-soft ring-1 ring-inset ring-ink-200"
                  >
                    <button
                      type="button"
                      aria-label={t("oneFewerCopy")}
                      disabled={copies <= 1}
                      onClick={() => setCopies((c) => Math.max(1, c - 1))}
                      className="flex size-9 items-center justify-center rounded-xl text-ink-600 transition hover:bg-ink-100 active:scale-90 disabled:opacity-30 disabled:hover:bg-transparent motion-reduce:transition-none"
                    >
                      <Minus className="size-4" />
                    </button>
                    <output
                      aria-live="polite"
                      className="flex w-12 justify-center text-center text-base font-semibold tabular-nums text-ink-900"
                    >
                      <AnimatedSwap value={copies} />
                    </output>
                    <button
                      type="button"
                      aria-label={t("oneMoreCopy")}
                      disabled={copies >= activeMaxCopies}
                      onClick={() => setCopies((c) => Math.min(c + 1, activeMaxCopies))}
                      className="flex size-9 items-center justify-center rounded-xl text-ink-600 transition hover:bg-ink-100 active:scale-90 disabled:opacity-30 disabled:hover:bg-transparent motion-reduce:transition-none"
                    >
                      <Plus className="size-4" />
                    </button>
                  </div>
                  {Number.isFinite(maxCopies) && copies >= activeMaxCopies && (
                    <p className="mt-1.5 text-xs text-ink-500">
                      {mixedOrder && Number.isFinite(orderCopyCap)
                        ? t("upToBooksOrder", { count: orderCopyCap })
                        : t("upToAtATime", { count: maxCopies })}
                    </p>
                  )}
                </div>

                {/* The rest of the order: other bindings or finishes of the same
                    book, on one shipping charge. With one version it's just the offer. */}
                <OrderVersions
                  rows={versionRows}
                  canAdd={!addBlockedReason && !busy}
                  addBlockedReason={addBlockedReason}
                  onAdd={() => {
                    addVersion();
                    document
                      .getElementById("order-book-section")
                      ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
                  }}
                  onEdit={(id) => {
                    editVersion(id);
                    document
                      .getElementById("order-book-section")
                      ?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
                  }}
                  onRemove={removeVersion}
                  onCopies={setVersionCopies}
                />

                {/* Print preflight — things that print "correctly" and still come
                    out wrong: text the trim will clip, a line that disappears
                    into the fold, a page with no artwork. Collapsed, because it is
                    advice rather than a step; shown here because this is the last
                    moment before it costs money to be wrong. */}
                <AnimatePresence initial={false}>
                {preflight.length > 0 && (
                  <Collapse key="preflight" stacked>
                  <div className="rounded-xl border border-accent-200 bg-accent-50 text-sm text-accent-800">
                    <button
                      type="button"
                      onClick={() => setCheckOpen((o) => !o)}
                      aria-expanded={checkOpen}
                      className="flex w-full items-center gap-2 px-3.5 py-3 text-left font-medium"
                    >
                      <TriangleAlert className="size-4 shrink-0" />
                      <span className="flex-1">
                        {t("preflightTitle", { count: preflight.length })}
                      </span>
                      <ChevronDown
                        className={cn(
                          "size-4 shrink-0 transition-transform duration-300 motion-reduce:transition-none",
                          checkOpen && "rotate-180",
                        )}
                      />
                    </button>
                    <AnimatePresence initial={false}>
                    {checkOpen && (
                      <Collapse key="preflight-detail">
                      <div className="space-y-2.5 border-t border-accent-200 px-3.5 pb-3 pt-2.5">
                        <ul className="space-y-1 pl-5 text-xs leading-relaxed">
                          {preflight.slice(0, 6).map((issue) => (
                            <li key={`${issue.code}:${issue.pageId}`} className="list-disc">
                              {preflightText(issue, t)}
                            </li>
                          ))}
                        </ul>
                        {preflight.length > 6 && (
                          <p className="pl-5 text-xs">{t("preflightMore", { count: preflight.length - 6 })}</p>
                        )}
                        {unsafeFixable.length > 0 && (
                          <Button size="sm" variant="secondary" onClick={moveTextInward}>
                            {t("moveTextInward")}
                          </Button>
                        )}
                        <p className="text-xs">
                          {t("preflightAdvisory")}
                        </p>
                      </div>
                      </Collapse>
                    )}
                    </AnimatePresence>
                  </div>
                  </Collapse>
                )}
                </AnimatePresence>
              </section>
              </CardBody>
              </Card>
              </div>

              {/* ---- 2 · Delivery -------------------------------------------- */}
              <div data-reveal>
              <Card id="order-delivery-section" className="scroll-mt-20 rounded-3xl">
              <CardBody className="p-5 sm:p-6">
              <section className="[&>*+*]:mt-5" aria-labelledby="order-delivery-heading">
                <SectionHeading
                  id="order-delivery-heading"
                  n={2}
                  title={t("steps.delivery")}
                  hint={t("section.deliveryHint")}
                  done={deliveryDone}
                  summary={deliverySummary}
                />

                {/* Saved address picker — lets returning customers reuse an address. */}
                {addressesLoading && savedAddresses.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs text-ink-400">
                    <Loader2 className="size-3.5 animate-spin" /> {t("loadingAddresses")}
                  </div>
                ) : savedAddresses.length > 0 ? (
                  <Field label={t("savedAddress")}>
                    <Select
                      options={[
                        { value: "", label: t("newAddress") },
                        ...savedAddresses.map((a) => ({ value: a.id, label: addressSummary(a) })),
                      ]}
                      value={selectedAddressId}
                      onChange={(e) => {
                        const a = savedAddresses.find((x) => x.id === e.target.value);
                        if (a) applyAddress(a);
                        else {
                          setSelectedAddressId("");
                          setCorrectedFromId("");
                        }
                      }}
                    />
                  </Field>
                ) : null}

                {/* Recipient — wrapped in a form with autocomplete tokens so the
                    browser can offer to autofill the whole shipping block at once.
                    Country comes first: it decides which fields, which delivery
                    speeds and which currency everything below applies to. */}
                <form
                  ref={addressFormRef}
                  className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                  onSubmit={(e) => e.preventDefault()}
                >
                  <Field
                    label={t("field.country")}
                    required
                    className="sm:col-span-2"
                    error={
                      unserviced
                        ? t("unservicedCountry", { country: countryLabel(country) })
                        : undefined
                    }
                  >
                    <Select
                      options={countrySelectOptions}
                      value={country}
                      onChange={(e) => {
                        editAddr(setCountry, e.target.value);
                        // A state or province belongs to the country it was typed
                        // for. Carried over, "CA" (California) would ride along to a
                        // German order as a state code, now that the field is
                        // hidden there and nobody would see it.
                        if (e.target.value !== country) {
                          setRegion("");
                          setShowOptionalRegion(false);
                        }
                        // Correcting the destination here is the strongest signal we
                        // get about where this person ships, so it replaces the guess
                        // for the rest of the session and the next visit — including
                        // the format picker back in the design flow, which would
                        // otherwise go on offering a binding checkout just refused.
                        rememberCountry(e.target.value);
                      }}
                      autoComplete="shipping country"
                    />
                  </Field>
                  <Field label={t("field.name")} required className="sm:col-span-2" error={missing(name, t("missing.name"))}>
                    <Input
                      value={name}
                      onChange={(e) => editAddr(setName, e.target.value)}
                      placeholder={t("placeholder.name")}
                      autoComplete="shipping name"
                    />
                  </Field>
                  <Field label={t("field.address")} required className="sm:col-span-2" error={missing(line1, t("missing.street"))}>
                    <Input
                      value={line1}
                      onChange={(e) => editAddr(setLine1, e.target.value)}
                      placeholder={t("placeholder.line1")}
                      autoComplete="shipping address-line1"
                    />
                  </Field>
                  <AnimatePresence initial={false}>
                    {(showLine2 || line2.trim()) && (
                      <Collapse key="line2" className="sm:col-span-2">
                        <Field label={t("field.line2")}>
                          <Input
                            value={line2}
                            onChange={(e) => editAddr(setLine2, e.target.value)}
                            autoComplete="shipping address-line2"
                          />
                        </Field>
                      </Collapse>
                    )}
                  </AnimatePresence>
                  {!(showLine2 || line2.trim()) && (
                    <button
                      type="button"
                      onClick={() => setShowLine2(true)}
                      className="-mt-1 justify-self-start text-xs font-medium text-ink-500 underline decoration-ink-300 underline-offset-2 transition hover:text-ink-700 sm:col-span-2"
                    >
                      {t("addLine2")}
                    </button>
                  )}
                  <Field label={t("field.city")} required error={missing(city, t("missing.city"))}>
                    <Input
                      value={city}
                      onChange={(e) => editAddr(setCity, e.target.value)}
                      autoComplete="shipping address-level2"
                    />
                  </Field>
                  {showRegion && (
                    <Field
                      label={t("field.region")}
                      required={regionRequired}
                      error={
                        regionUnrecognised
                          ? t("region.pickFromList")
                          : regionRequired
                            ? missing(region, t("missing.region"))
                            : undefined
                      }
                      hint={
                        regionOptions.length > 0
                          ? undefined
                          : regionRequired
                            ? t("region.codeHint", { example: PROBE_STATE[destination] ?? "AB" })
                            : undefined
                      }
                    >
                      {/* A picker wherever the codes have been verified, because the
                          carrier wants "CA", not "California", and rejects the address
                          outright otherwise — after payment, in the countries that also
                          need a tax id. Elsewhere it stays a text field with an example
                          rather than a guessed-at list the customer couldn't override. */}
                      {regionOptions.length > 0 ? (
                        <Select
                          options={regionOptions}
                          value={region}
                          onChange={(e) => editAddr(setRegion, e.target.value)}
                          autoComplete="shipping address-level1"
                        />
                      ) : (
                        <Input
                          value={region}
                          onChange={(e) => editAddr(setRegion, e.target.value)}
                          autoComplete="shipping address-level1"
                        />
                      )}
                    </Field>
                  )}
                  <Field label={t("field.postal")} required error={missing(postal, t("missing.postal"))}>
                    <Input
                      value={postal}
                      onChange={(e) => editAddr(setPostal, e.target.value)}
                      autoComplete="shipping postal-code"
                    />
                  </Field>
                  {!showRegion && (
                    <button
                      type="button"
                      onClick={() => setShowOptionalRegion(true)}
                      className="-mt-1 justify-self-start text-xs font-medium text-ink-500 underline decoration-ink-300 underline-offset-2 transition hover:text-ink-700 sm:col-span-2"
                    >
                      {t("region.addOptional")}
                    </button>
                  )}
                  <Field
                    label={t("field.phone")}
                    required
                    htmlFor="order-phone"
                    tip={t("phoneTip")}
                    error={(phoneShown ? phoneError : null) ?? missing(phone, t("missing.phone"))}
                  >
                    <Input
                      id="order-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => editAddr(setPhone, e.target.value)}
                      onBlur={() => setFormatTouched((t) => ({ ...t, phone: true }))}
                      autoComplete="shipping tel"
                    />
                  </Field>
                  <Field label={t("field.email")} className="sm:col-span-2" tip={t("emailTip")}>
                    <Input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => editAddr(setContactEmail, e.target.value)}
                      autoComplete="email"
                    />
                  </Field>
                  {/* Only rendered where customs actually demands it — three countries
                      today. Showing it everywhere would ask every customer for a
                      government id to buy a picture book. */}
                  {taxIdRequired && (
                    <Field
                      label={t("recipientTaxId", { label: taxIdLabel })}
                      required
                      htmlFor="order-tax-id"
                      className="sm:col-span-2"
                      hint={t("taxIdHint")}
                      error={(taxIdShown ? taxIdError : null) ?? missing(taxId, t("missing.taxId", { label: taxIdLabel }))}
                    >
                      <Input
                        id="order-tax-id"
                        value={taxId}
                        onChange={(e) => editAddr(setTaxId, e.target.value)}
                        onBlur={() => setFormatTouched((t) => ({ ...t, taxId: true }))}
                      />
                    </Field>
                  )}
                </form>

                {/* The carrier's verdict on the address, from the live quote. Asked
                    here — while it's still free — because a mismatch discovered
                    after payment parks the print job awaiting manual confirmation. */}
                <AnimatePresence initial={false}>
                  {showSuggestionCard && validation && (
                    <Collapse key="suggestion" stacked>
                      <AddressSuggestion
                        validation={validation}
                        entered={enteredAddress}
                        choice={addressChoiceForSuggestion}
                        onUseSuggested={applyAddressChoice}
                        onKeepEntered={keepEnteredAddress}
                      />
                    </Collapse>
                  )}
                </AnimatePresence>

                {/* Right after taking the carrier's version the old verdict no longer
                    applies (it was about the previous address) and the new one is
                    still on its way. Say so, rather than letting the card vanish. */}
                <AnimatePresence initial={false}>
                  {!showSuggestionCard && adoptedCarrierAddress && (
                    <Collapse key="corrected" stacked>
                      <p
                        role="status"
                        className="flex items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-3.5 py-2.5 text-xs text-ink-600"
                      >
                        <MapPin className="size-3.5 shrink-0 text-brand-600" />
                        {quoteIsCurrent
                          ? t("correctedAddress")
                          : t("correctedAddressChecking")}
                      </p>
                    </Collapse>
                  )}
                </AnimatePresence>

                {/* Save this address for faster reordering next time. */}
                <label className="flex items-center gap-2 text-sm text-ink-600">
                  <input
                    type="checkbox"
                    checked={saveForNextTime}
                    onChange={(e) => setSaveForNextTime(e.target.checked)}
                    className="size-4 rounded border-ink-300 text-brand-600 focus:ring-brand-400"
                  />
                  {t("saveAddress")}
                </label>

                {/* Delivery speed. Cards rather than a dropdown because the choice
                    is between a time and a price, and neither fits in an option
                    label — a customer picking blind between five names is how "why
                    is this taking three weeks" happens. */}
                <Field label={tShip("speed.label")} required>
                  {shippingChoices.length === 0 ? (
                    <p className="text-xs text-ink-400">
                      {!marketsLoaded
                        ? t("block.loadingDestinations")
                        : countryOptions.length === 0
                          ? tShip("speed.noDestinations")
                          : unserviced || !country
                            ? tShip("speed.chooseDestination")
                            : tShip("speed.noneAvailable")}
                    </p>
                  ) : (
                    <LayoutGroup id="shipping-speed">
                      <div className="space-y-2" role="radiogroup" aria-label={tShip("speed.label")}>
                        {shippingChoices.map((option) => {
                          const selected = shipping === option.value;
                          // The rows are the published rate table, measured ahead
                          // of time; the order is priced by a live provider quote
                          // for this exact address. Once that quote is in for the
                          // speed on screen it is what gets charged, so the
                          // selected row shows it — otherwise it can sit a few
                          // cents off the summary's shipping line.
                          const fromQuote =
                            selected && priceIsCurrent && quote != null && quoteCurrency === currency;
                          const price = fromQuote
                            ? fromMinorUnits(quote.lines.listShippingMinor, currency)
                            : option.price;
                          const loading = !fromQuote && option.loading;
                          const unavailable = option.unavailable;
                          const Icon = SPEED_ICON[option.value] ?? Truck;
                          return (
                            <label
                              key={option.value}
                              className={cn(
                                "group/speed relative flex items-center gap-3 rounded-2xl bg-white px-3 py-3 text-sm ring-1 ring-inset transition duration-200 motion-reduce:transition-none",
                                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400",
                                unavailable != null
                                  ? "cursor-not-allowed opacity-60 ring-ink-200"
                                  : selected
                                    ? "cursor-pointer bg-brand-50/60 ring-transparent"
                                    : "cursor-pointer ring-ink-200 hover:-translate-y-px hover:shadow-soft hover:ring-ink-300",
                              )}
                            >
                              {selected && (
                                <motion.span
                                  layoutId="speed-selection"
                                  aria-hidden
                                  transition={springSoft}
                                  className="pointer-events-none absolute inset-0"
                                  style={{
                                    borderRadius: 16,
                                    boxShadow:
                                      "0 0 0 2px var(--color-brand-500), 0 10px 28px -14px color-mix(in srgb, var(--color-brand-600) 55%, transparent)",
                                  }}
                                />
                              )}
                              <input
                                type="radio"
                                name="shipping-method"
                                checked={selected}
                                disabled={unavailable != null}
                                onChange={() => setShipping(option.value)}
                                className="sr-only"
                              />
                              <span
                                aria-hidden
                                className={cn(
                                  "relative flex size-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-300",
                                  selected ? "bg-brand-600 text-white" : "bg-ink-100 text-ink-500",
                                )}
                              >
                                <Icon className="size-[18px]" />
                              </span>
                              <span className="relative min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="font-medium text-ink-800">{option.label}</span>
                                  {option.value === cheapestSpeed && cheapestSpeed !== fastestSpeed && (
                                    <SpeedBadge tone="green">{tShip("speed.cheapest")}</SpeedBadge>
                                  )}
                                  {option.value === fastestSpeed && cheapestSpeed !== fastestSpeed && (
                                    <SpeedBadge tone="brand">{tShip("speed.fastest")}</SpeedBadge>
                                  )}
                                </span>
                                <span className="block text-xs text-ink-500">
                                  {unavailable ?? option.transit ?? tShip("speed.timeAtCheckout")}
                                </span>
                              </span>
                              <span className="relative flex shrink-0 items-center gap-2 text-sm font-semibold text-ink-800">
                                {loading ? (
                                  <Loader2
                                    aria-label={tShip("speed.checkingPrice")}
                                    className="size-4 animate-spin text-ink-400 motion-reduce:animate-none"
                                  />
                                ) : unavailable != null ? (
                                  tShip("speed.unavailable")
                                ) : price == null ? (
                                  "—"
                                ) : price === 0 ? (
                                  tShip("speed.free")
                                ) : (
                                  <AnimatedMoney value={price} currency={currency} />
                                )}
                                <AnimatePresence initial={false}>
                                  {selected && (
                                    <motion.span
                                      key="tick"
                                      initial={{ scale: 0, opacity: 0 }}
                                      animate={{ scale: 1, opacity: 1 }}
                                      exit={{ scale: 0, opacity: 0, transition: { duration: 0.12 } }}
                                      transition={spring}
                                      className="flex size-5 items-center justify-center rounded-full bg-brand-600 text-white"
                                    >
                                      <Check className="size-3" strokeWidth={3.5} />
                                    </motion.span>
                                  )}
                                </AnimatePresence>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </LayoutGroup>
                  )}
                </Field>
              </section>
              </CardBody>
              </Card>
              </div>

              {/* ---- 3 · Payment (in-app only) ------------------------------- */}
              {payStep && (
                <div data-pay-step>
                  <Card id="order-payment-section" className="scroll-mt-20 rounded-3xl">
                    <CardBody className="p-5 sm:p-6">
                      <section className="[&>*+*]:mt-5" aria-labelledby="order-payment-heading">
                        <SectionHeading
                          id="order-payment-heading"
                          n={3}
                          title={t("steps.payment")}
                          hint={t("section.paymentHint")}
                          summary={t("securePayment")}
                        />
                        <LazyPaymentPanel
                          payment={payStep.payment}
                          deliveryAddress={deliveryContact}
                          legalNote={euRules ? <PersonalisedGoodsNote /> : undefined}
                          onBack={() => setPayStep(null)}
                          backLabel={t("changeOrder")}
                        />
                      </section>
                    </CardBody>
                  </Card>
                </div>
              )}
            </fieldset>

        <aside id="order-summary" className="scroll-mt-20 lg:sticky lg:top-20">
          <div data-reveal>
            <Card className="overflow-hidden rounded-3xl shadow-lifted">
              {/* The book itself, large — the thing being bought, before the numbers. */}
              <CoverStage className="px-5 pb-6 pt-8">
                <motion.div
                  key={product.sku}
                  initial={{ scale: 0.93, opacity: 0.5, y: 6 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  transition={spring}
                >
                  <CheckoutCover project={project} width={product.trim.widthIn >= product.trim.heightIn ? 168 : 132} />
                </motion.div>
              </CoverStage>
              <div className="px-5 pt-4 text-center">
                <p className="font-hand text-lg font-semibold leading-none text-brand-600">{t("yourOrder")}</p>
                <p className="mt-1 truncate font-editorial text-xl font-semibold text-ink-900">
                  {project.title || t("untitledBook")}
                </p>
                <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-ink-500">
                  <span>
                    {product.trim.widthIn}×{product.trim.heightIn}″
                  </span>
                  <span aria-hidden>·</span>
                  <AnimatedSwap
                    value={
                      mixedOrder
                        ? t("meta.versions", { count: versions.length })
                        : t("meta.printedPages", { count: pageCount })
                    }
                  />
                  <span aria-hidden>·</span>
                  <AnimatedSwap value={t("meta.copies", { count: totalCopies })} />
                </p>
              </div>

              <CardBody className="space-y-5 pt-4">
                {/* What was chosen, each with the picture of it — so the last look
                    before paying is the same cloth, foil and binding they picked. */}
                {/* With several versions, the list of them instead: the pictures
                    describe one version, and which one would be a guess. */}
                <div className="divide-y divide-ink-100">
                  <AnimatePresence initial={false}>
                    {mixedOrder
                      ? versions.map((v, i) => (
                          <Collapse key={`version-${v.id}`}>
                            <div className="flex items-center gap-3 py-2.5">
                              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ink-100 text-sm font-semibold text-ink-600 ring-1 ring-inset ring-ink-200">
                                {i + 1}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-xs font-semibold uppercase tracking-wider text-ink-400">
                                  {t("meta.copies", { count: v.copies })}
                                </span>
                                <span className="block truncate text-sm font-medium capitalize text-ink-800">
                                  {v.label}
                                </span>
                              </span>
                            </div>
                          </Collapse>
                        ))
                      : specRows.map((row) => (
                          <Collapse key={row.key}>
                            <SpecRow row={row} />
                          </Collapse>
                        ))}
                  </AnimatePresence>
                </div>

                <TearLine className="!my-0" />
                <div className="text-sm">
                  {quote ? (
                    <div className="relative">
                      <div
                        aria-live="polite"
                        className={cn(
                          "transition-opacity duration-300 motion-reduce:transition-none",
                          quoting && "opacity-45",
                        )}
                      >
                        <QuoteLines quote={quote} versionLabels={versionLabels} />
                      </div>
                      <AnimatePresence initial={false}>
                        {quoting && (
                          <motion.div
                            key="updating"
                            role="status"
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0 }}
                            className="absolute right-0 top-0 inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-ink-600 shadow-soft ring-1 ring-ink-100"
                          >
                            <Loader2 className="size-3 animate-spin motion-reduce:animate-none" /> {t("quoting")}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  ) : quoting ? (
                    <div role="status" aria-label={t("quoting")} className="space-y-2.5">
                      <div className="h-4 w-full animate-pulse rounded-full bg-ink-100" />
                      <div className="h-4 w-4/5 animate-pulse rounded-full bg-ink-100" />
                      <div className="h-6 w-full animate-pulse rounded-full bg-ink-100" />
                    </div>
                  ) : quoteError ? (
                    <div role="alert" className="space-y-2">
                      <p className="leading-relaxed text-danger-600">{quoteError}</p>
                      <Button size="sm" variant="secondary" onClick={() => setQuoteRetry((n) => n + 1)}>
                        {t("tryAgain")}
                      </Button>
                    </div>
                  ) : (
                    <p className="leading-relaxed text-ink-500">
                      {t("quoteHint")}
                    </p>
                  )}
                  {/* Only once there's a total: a code is validated against the
                      order value, so offering the box before the price is known
                      would be checking it against nothing. Locked while preparing,
                      for the same reason as the form. */}
                  <AnimatePresence initial={false}>
                    {quote && (
                      <Collapse key="coupon" stacked>
                        <fieldset disabled={busy || paying} className="m-0 mt-3 min-w-0 border-0 p-0">
                          <QuoteCouponField
                            applied={
                              quote.discount?.code
                                ? {
                                    code: quote.discount.code,
                                    summary: quote.discount.summary,
                                    amountMinor: quote.discount.amountMinor,
                                    notes: quote.discount.notes,
                                  }
                                : null
                            }
                            rejection={codeMessage}
                            currency={quoteCurrency}
                            pending={quoting}
                            onApply={(code) => {
                              codeRef.current = code;
                              setCodeMessage(null);
                              setCodeVersion((v) => v + 1);
                            }}
                            onRemove={() => {
                              codeRef.current = "";
                              setCodeMessage(null);
                              setCodeVersion((v) => v + 1);
                            }}
                          />
                        </fieldset>
                      </Collapse>
                    )}
                  </AnimatePresence>
                  {/* What else this order earns — shown before the button, because
                      a reward discovered in a receipt changed nobody's mind. */}
                  {quote && quoteIsCurrent && priceIsCurrent && (
                    <OfferPreviewNote
                      className="mt-3"
                      itemType="print"
                      amount={
                        quoteCurrency === pricingSettings.baseCurrency
                          ? fromMinorUnits(quote.lines.totalMinor, quoteCurrency)
                          : undefined
                      }
                      productId={offerableCatalog.get(product.sku)?.id}
                      projectId={project.id}
                    />
                  )}
                </div>

                <AnimatePresence initial={false}>
                  {busy && (
                    <Collapse key="busy">
                      <div
                        role="status"
                        aria-live="polite"
                        className="rounded-2xl bg-brand-50 px-3.5 py-3 text-sm text-brand-700 ring-1 ring-inset ring-brand-100"
                      >
                        <div className="flex items-center gap-2">
                          <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />
                          <span className="min-w-0 truncate" title={status}>
                            {status}
                          </span>
                        </div>
                      </div>
                    </Collapse>
                  )}
                </AnimatePresence>

                {/* What's still missing is the step bar's job; here only the moment
                    everything is ready gets said. */}
                <AnimatePresence initial={false}>
                  {!busy && remaining.length === 0 && (
                    <motion.p
                      key="ready"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2 }}
                      className="flex items-center gap-2 rounded-2xl bg-success-50 px-3.5 py-3 text-sm font-medium text-success-700 ring-1 ring-inset ring-success-100"
                    >
                      <span className="flex size-5 items-center justify-center rounded-full bg-success-500 text-white">
                        <Check className="size-3" strokeWidth={3.5} />
                      </span>
                      {t("ready")}
                    </motion.p>
                  )}
                </AnimatePresence>

                <Button
                  size="lg"
                  className="w-full"
                  onClick={() => (payStep ? scrollToPayStep() : void beginRender())}
                  loading={busy}
                  disabled={busy || !(canOrder || addressFixable) || !accessGate.ok}
                  leftIcon={ready && !busy ? <Lock className="size-4" /> : undefined}
                >
                  {checkoutCtaLabel}
                </Button>

                {euRules && !testOrder && (
                  <div className="space-y-1.5">
                    {/* In-app, the binding button is in the pay step, which says so itself. */}
                    {!inAppFlow && <BindingOrderNote button={buyNowLabel} />}
                    <PersonalisedGoodsNote />
                  </div>
                )}

                <AnimatePresence initial={false}>
                  {!busy && checkoutBlockReason && (
                    <Collapse key="block-reason">
                      <p className="text-center text-xs leading-relaxed text-ink-500">{checkoutBlockReason}</p>
                    </Collapse>
                  )}
                </AnimatePresence>

                {isAdmin && (
                  <div className="rounded-2xl border border-dashed border-accent-300 bg-accent-50/70 px-3.5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-accent-900">{t("testOrder.title")}</p>
                      <Toggle
                        checked={testOrderChosen}
                        onChange={setTestOrderChosen}
                        disabled={busy}
                        label={t("testOrder.title")}
                      />
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-accent-800">
                      {t("testOrder.note")}
                    </p>
                  </div>
                )}

                <p className="flex items-center justify-center gap-1.5 text-xs text-ink-400">
                  <ShieldCheck className="size-3.5 shrink-0" />
                  {t("securePaymentStripe")}
                  <InfoHint title={t("securePayment")} side="top">
                    {t("paymentNote")}
                  </InfoHint>
                </p>
              </CardBody>
            </Card>
          </div>
        </aside>
      </div>
      </div>
    </div>
  );
}

function SectionHeading({
  id,
  n,
  title,
  hint,
  done,
  summary,
}: {
  id: string;
  n: number;
  title: string;
  hint: string;
  /** Everything this section asks for has been settled. */
  done?: boolean;
  /** The answer so far, in a few words — for skimming back up the page. */
  summary?: string;
}) {
  return (
    <div className="flex items-start gap-3.5">
      <SectionNumeral n={n} done={done} />
      <div className="min-w-0 flex-1 pt-0.5">
        <h2 id={id} className="flex items-center gap-2 font-editorial text-[1.35rem] font-semibold leading-7 tracking-tight text-ink-900">
          {title}
          <InfoHint title={title} align="start" className="font-sans">
            {hint}
          </InfoHint>
        </h2>
      </div>
      {summary && (
        <span className="mt-1.5 hidden max-w-[45%] shrink-0 rounded-full bg-paper-100 px-3 py-1 text-xs font-medium text-ink-600 ring-1 ring-inset ring-paper-400 sm:inline-flex">
          <AnimatedSwap value={summary} className="capitalize" />
        </span>
      )}
    </div>
  );
}

interface CheckoutStep {
  /** The element id to scroll to. */
  id: string;
  label: string;
  done: boolean;
  /** Last step only: everything before it is settled and it can be taken. */
  ready?: boolean;
}

/**
 * Where the customer is in the order, pinned to the top while they scroll: done
 * steps tick, the first unfinished one is lit, the rest wait. Each is a way to
 * jump there — on a form this long the overview is also the navigation.
 */
function CheckoutSteps({ steps, onJump }: { steps: CheckoutStep[]; onJump: (id: string) => void }) {
  const t = useCheckoutT("order");
  const activeIndex = Math.max(
    0,
    steps.findIndex((step) => !step.done),
  );
  return (
    <nav
      aria-label={t("progress")}
      className="sticky top-0 z-20 mt-6 border-y border-paper-300/80 bg-canvas/80 backdrop-blur-xl"
    >
      <ol className="mx-auto flex w-full max-w-6xl items-center px-4 py-2.5 sm:px-6">
        {steps.map((step, i) => {
          const done = step.done;
          const active = i === activeIndex;
          const last = i === steps.length - 1;
          return (
            <li key={step.id} className={cn("flex items-center", !last && "flex-1")}>
              <button
                type="button"
                onClick={() => onJump(step.id)}
                aria-current={active ? "step" : undefined}
                className="group/step flex items-center gap-2 rounded-full py-1 pr-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                <span
                  className={cn(
                    "relative flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-300 motion-reduce:transition-none",
                    done || step.ready
                      ? "bg-brand-600 text-white"
                      : active
                        ? "bg-ink-900 text-white"
                        : "bg-white text-ink-400 ring-1 ring-inset ring-ink-200",
                  )}
                >
                  {active && !done && (
                    <motion.span
                      aria-hidden
                      className="absolute inset-0 rounded-full ring-2 ring-ink-900/30"
                      animate={{ scale: [1, 1.5], opacity: [0.7, 0] }}
                      transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
                    />
                  )}
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span
                      key={done ? "done" : step.ready ? "ready" : "n"}
                      initial={{ scale: 0.3, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.3, opacity: 0 }}
                      transition={spring}
                      className="flex"
                    >
                      {done ? (
                        <DrawnCheck className="size-3.5" />
                      ) : step.ready ? (
                        <Lock className="size-3.5" />
                      ) : (
                        i + 1
                      )}
                    </motion.span>
                  </AnimatePresence>
                </span>
                <span
                  className={cn(
                    "text-sm font-medium transition-colors duration-300 motion-reduce:transition-none",
                    done || active ? "text-ink-900" : "text-ink-400 group-hover/step:text-ink-600",
                  )}
                >
                  {step.label}
                </span>
              </button>
              {!last && (
                <span aria-hidden className="mx-2 h-0.5 flex-1 overflow-hidden rounded-full bg-ink-100 sm:mx-4">
                  <motion.span
                    className="block h-full origin-left rounded-full bg-brand-500"
                    initial={false}
                    animate={{ scaleX: done ? 1 : 0 }}
                    transition={{ duration: 0.5, ease: EASE_OUT }}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

interface SpecRowData {
  key: string;
  label: string;
  value: string;
  photos: ReturnType<typeof resolvedPhotosFor>;
  swatch?: string;
  kind: SwatchKind;
}

/** One choice in the order summary, with the picture of what was chosen. */
function SpecRow({ row }: { row: SpecRowData }) {
  const hasVisual = row.photos.length > 0 || Boolean(row.swatch) || row.kind !== "plain";
  const value = row.key === "binding" ? row.value.charAt(0).toUpperCase() + row.value.slice(1) : row.value;
  return (
    <div className="flex items-center gap-3 py-2.5">
      <span className="group/tile relative size-10 shrink-0 overflow-hidden rounded-xl bg-ink-100 ring-1 ring-inset ring-ink-200">
        {hasVisual ? (
          <OptionVisual photo={row.photos[0]} swatch={row.swatch} kind={row.kind} label={row.value} />
        ) : (
          <span className="flex size-full items-center justify-center text-ink-400">
            <BookOpen className="size-4" />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold uppercase tracking-wider text-ink-400">{row.label}</span>
        <AnimatedSwap value={value} className="w-full text-sm font-medium text-ink-800" />
      </span>
    </div>
  );
}

const SPEED_ICON: Partial<Record<ShippingMethod, typeof Truck>> = {
  Budget: Package,
  Standard: Truck,
  StandardPlus: Truck,
  Express: Zap,
  Overnight: Rocket,
};

function SpeedBadge({ tone, children }: { tone: "green" | "brand"; children: string }) {
  return (
    <span
      className={cn(
        "rounded-full px-1.5 py-px text-xs font-semibold uppercase tracking-wide",
        tone === "green" ? "bg-success-100 text-success-700" : "bg-brand-100 text-brand-700",
      )}
    >
      {children}
    </span>
  );
}

/**
 * "5–8 business days", or null when the provider didn't say.
 *
 * Null rather than a guess. The figure includes production, varies by country,
 * and is the one part of this screen a customer will hold us to — inventing it
 * from the tier's name is how "Express" comes to mean whatever they hoped.
 */
function transitLabel(
  tShip: CheckoutT<"shipping">,
  min: number | undefined,
  max: number | undefined,
): string | null {
  if (min == null && max == null) return null;
  const low = min ?? max;
  const high = max ?? min;
  if (low == null || high == null) return null;
  return low === high
    ? tShip("speed.transitDays", { count: high })
    : tShip("speed.transitRange", { min: low, max: high });
}

/** A preflight finding in the customer's language; the core's English for a code it doesn't know. */
function preflightText(issue: ReturnType<typeof preflightInterior>[number], t: CheckoutT<"order">): string {
  const page = issue.pageLabel;
  switch (issue.code) {
    case "text-crosses-gutter":
      return t("preflight.textCrossesGutter", { page });
    case "text-outside-safe-area":
      return t("preflight.textOutsideSafeArea", { page });
    case "page-has-no-artwork":
      return t("preflight.pageHasNoArtwork", { page });
    default:
      return issue.message;
  }
}

function money(amount: string, currency: string): string {
  const n = Number(amount);
  if (Number.isNaN(n)) return `${amount} ${currency}`;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

function QuoteLines({
  quote,
  versionLabels,
}: {
  quote: PrintQuoteView;
  /** Print SKU → what the customer calls that version. */
  versionLabels: Map<string, string>;
}) {
  const t = useCheckoutT("order");
  const { lines } = quote;
  const currency = lines.currency || "USD";
  // Display only: every figure below is an integer the server already settled, and
  // none of them is added to, subtracted from or compared with another here.
  const major = (minor: number) => fromMinorUnits(minor, currency);
  const exclusive = lines.taxBehavior === "exclusive";
  return (
    <div className="space-y-1.5 text-ink-700">
      {/* A mixed order has no one unit price: a line per version, at its own. */}
      {lines.items && lines.items.length > 1 ? (
        lines.items.map((item) => {
          const label = versionLabels.get(item.printSku) ?? t("lineBook");
          return (
            <Row
              key={item.printSku}
              label={
                <span className="capitalize">
                  {t("lineVersion", {
                    label,
                    copies: item.copies,
                    price: money(String(major(item.listUnitMinor)), currency),
                  })}
                </span>
              }
              value={<AnimatedMoney value={major(item.listItemsMinor)} currency={currency} />}
            />
          );
        })
      ) : (
        <Row
          label={t("lineBooks", { copies: lines.copies, price: money(String(major(lines.listUnitMinor)), currency) })}
          value={<AnimatedMoney value={major(lines.listItemsMinor)} currency={currency} />}
        />
      )}
      {/* One row per discount, each a share of the same sticker price above, so a
          member perk and a code read as two numbers a buyer can check. */}
      <AnimatePresence initial={false}>
        {lines.discounts
          .filter((d) => d.amountMinor > 0)
          .map((d, i) => (
            <Collapse key={`discount-${i}-${d.source}`}>
              <div className="flex items-center justify-between text-success-700">
                <span>
                  {d.label}
                  {d.percentOff > 0 && !quote.discount?.atCost ? ` (${d.percentOff}%)` : ""}
                </span>
                <span>
                  −<AnimatedMoney value={major(d.amountMinor)} currency={currency} />
                </span>
              </div>
            </Collapse>
          ))}
      </AnimatePresence>
      {/* The sticker postage, always: the discount row above already carries any
          at-cost reduction, so books + shipping − discount (+ tax) is the total. */}
      <Row label={t("lineShipping")} value={<AnimatedMoney value={major(lines.listShippingMinor)} currency={currency} />} />
      {exclusive && lines.taxMinor > 0 && (
        <Row label={t("lineTax")} value={<AnimatedMoney value={major(lines.taxMinor)} currency={currency} />} />
      )}
      <div className="!my-3 h-px bg-ink-100" />
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold text-ink-800">{totalLabel(quote, t)}</span>
        <PricePulse value={lines.totalMinor}>
          <AnimatedMoney
            value={major(lines.totalMinor)}
            currency={currency}
            className="font-editorial text-2xl font-semibold text-ink-900"
          />
        </PricePulse>
      </div>
      {!exclusive && lines.taxMinor > 0 && (
        <p className="text-xs text-ink-400">
          {t("taxIncluded", { amount: money(String(major(lines.taxMinor)), currency) })}
        </p>
      )}
      {/* Said as what the buyer pays, not as a claim about how tax was treated: with no tax in the
          total, the total is all there is. */}
      {lines.taxMinor === 0 && (
        <p className="text-xs text-ink-400">{t("noTax")}</p>
      )}
    </div>
  );
}

function totalLabel(quote: PrintQuoteView | null, t: CheckoutT<"order">): string {
  return quote ? t("total") : t("lineTotal");
}

function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 text-ink-600">{label}</span>
      <span className="text-ink-700">{value}</span>
    </div>
  );
}
