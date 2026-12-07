"use client";

/**
 * Admin → Commerce & Orders → Invoices.
 *
 * Our own invoices, end to end: the register of everything issued (with batch
 * download for bookkeeping), the purchases still waiting for their invoice, and
 * every setting of the invoice itself next to a live preview.
 */
import { useState } from "react";
import { Tabs } from "../../../components/Tabs";
import { InvoiceRegisterView } from "./InvoiceRegisterView";
import { InvoiceSettingsView } from "./InvoiceSettingsView";
import { UninvoicedView } from "./UninvoicedView";
import { useUrlState } from "../../useUrlState";

const VIEWS = [
  { id: "register", label: "Register" },
  { id: "pending", label: "To invoice" },
  { id: "design", label: "Design & content" },
];

export function InvoicesTab() {
  const [view, setView] = useUrlState("view", "register", VIEWS.map((v) => v.id));
  // Bumped when invoices are issued elsewhere, so the register reloads.
  const [registerKey, setRegisterKey] = useState(0);
  return (
    <div className="space-y-5">
      <Tabs items={VIEWS} value={view} onChange={setView} />
      {view === "register" && <InvoiceRegisterView key={registerKey} />}
      {view === "pending" && <UninvoicedView onIssued={() => setRegisterKey((k) => k + 1)} />}
      {view === "design" && <InvoiceSettingsView />}
    </div>
  );
}
