"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { CalendarClock, History, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FollowupRow, WorkflowEntry, WorkflowKind } from "@/lib/inbox/enquiry-workflow";

type Details = { entries?: WorkflowEntry[]; day?: string; historyLimited?: boolean; error?: string };
type Queue = { rows?: FollowupRow[]; day?: string; limited?: boolean; error?: string };
const activityNames: Record<WorkflowEntry["kind"], string> = {
  claim: "Claimed enquiry",
  product: "Product enquiry",
  stock: "Stock checked",
  payment: "Payment / invoice",
  followup: "Follow-up scheduled",
  done: "Follow-up completed",
  note: "Internal note",
  reply: "Outgoing message in CRM",
  incoming: "Incoming message in CRM",
};

async function getEnquiries<T extends { error?: string }>(query: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch("/api/enquiries" + query, { cache: "no-store", signal });
  const data = await res.json() as T;
  if (!res.ok) throw new Error(data.error || "Couldn't load enquiries.");
  return data;
}

export function TodayFollowups() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Queue>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    getEnquiries<Queue>("", controller.signal).then(setData).catch((error: Error) => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [open, refresh]);

  const reload = () => { setError(""); setData(undefined); setRefresh((value) => value + 1); };
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { reload(); setOpen(true); }}>
        <CalendarClock className="size-4" /> Today’s follow-ups
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Today’s follow-ups</DialogTitle>
            <DialogDescription>Open enquiries due today or overdue, in Hyderabad time.</DialogDescription>
          </DialogHeader>
          {error ? <p role="alert">{error}</p> : !data ? <p>Loading follow-ups…</p> : (
            <div className="max-h-[60vh] space-y-2 overflow-auto">
              {data.limited && <p className="text-xs text-muted-foreground">Showing a limited set of recent follow-ups.</p>}
              {data.rows?.length ? data.rows.map((row) => (
                <Link key={row.conversationId} href={`/inbox?c=${row.conversationId}`} onClick={() => setOpen(false)}
                  className="block rounded-md border p-2 focus-visible:ring-2">
                  <span className="block font-medium">{row.title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {row.dueOn < (data.day ?? "") ? "Overdue" : "Today"} · {row.dueOn} · {row.owner || "Unassigned"}
                  </span>
                  {row.detail && <span className="block break-words text-xs">{row.detail}</span>}
                </Link>
              )) : <p className="text-muted-foreground">No open follow-ups due today.</p>}
            </div>
          )}
          <Button variant="outline" size="sm" className="justify-self-start" onClick={reload}>Refresh</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EnquiryWorkflow({
  conversationId, contactId, canEdit, canClaim, onClaim, onConflict,
}: {
  conversationId: string; contactId: string; canEdit: boolean; canClaim: boolean;
  onClaim: (id: string) => void; onConflict: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Details>();
  const [error, setError] = useState("");
  const [kind, setKind] = useState<WorkflowKind>("followup");
  const [dueOn, setDueOn] = useState("");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    getEnquiries<Details>(`?contact=${contactId}`, controller.signal).then(setData).catch((error: Error) => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [open, contactId, refresh]);

  const save = async (action: WorkflowKind, event?: FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/enquiries", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: action, conversationId, detail: action === "claim" || action === "done" ? "" : detail,
          dueOn: action === "followup" ? dueOn || data?.day : null,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        if (res.status === 409) onConflict();
        throw new Error(result.error || "Couldn't save this enquiry.");
      }
      if (result.assignedAgentId) onClaim(result.assignedAgentId);
      if (result.warning) toast.warning(result.warning);
      else toast.success(activityNames[action]);
      setDetail("");
      setRefresh((value) => value + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save this enquiry.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2">
      {canClaim && <Button size="sm" disabled={busy} onClick={() => void save("claim")}>
        <UserCheck className="size-4" /> Claim enquiry
      </Button>}
      <Button variant="outline" size="sm" onClick={() => { setError(""); setOpen(true); }}>
        <History className="size-4" /> Customer timeline
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Customer timeline</DialogTitle>
            <DialogDescription>Internal enquiry activity for this customer. Nothing here sends a WhatsApp message.</DialogDescription>
          </DialogHeader>
          {canEdit && (
            <form onSubmit={(event) => void save(kind, event)} className="space-y-2">
              <label className="grid gap-1">
                Activity
                <select className="rounded-md border bg-background p-2" value={kind}
                  onChange={(event) => setKind(event.target.value as WorkflowKind)}>
                  <option value="followup">Schedule follow-up</option>
                  <option value="done">Mark follow-up done</option>
                  <option value="product">Save product link or note</option>
                  <option value="stock">Record stock check</option>
                  <option value="payment">Record payment / invoice number</option>
                </select>
              </label>
              {kind === "followup" && (
                <label className="grid gap-1">Due date (IST)
                  <Input type="date" value={dueOn || data?.day || ""} onChange={(event) => setDueOn(event.target.value)} required />
                </label>
              )}
              {kind !== "done" && (
                <label className="grid gap-1">Details
                  <textarea className="min-h-16 rounded-md border bg-background p-2" maxLength={500}
                    value={detail} onChange={(event) => setDetail(event.target.value)} required={kind !== "followup"}
                    placeholder={kind === "payment" ? "Amount received and invoice number. No card or bank details." : "Add a short note"} />
                </label>
              )}
              <Button size="sm" type="submit" disabled={busy || (kind === "followup" && !dueOn && !data?.day)}>Save activity</Button>
            </form>
          )}
          {error ? <p role="alert">{error}</p> : !data ? <p>Loading history…</p> : (
            <div className="space-y-2">
              {data.historyLimited && <p className="text-xs text-muted-foreground">Showing up to 80 recent activities.</p>}
              {data.entries?.length ? data.entries.map((entry) => (
                <div key={entry.id} className="rounded-md border p-2">
                  <p className="font-medium">{activityNames[entry.kind]}{entry.dueOn ? ` · ${entry.dueOn}` : ""}</p>
                  <p className="text-xs text-muted-foreground">
                    {entry.actor}{entry.role ? ` · ${entry.role}` : ""} · {new Date(entry.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                  </p>
                  {entry.detail && <p className="whitespace-pre-wrap break-words">{entry.detail}</p>}
                </div>
              )) : <p className="text-muted-foreground">No enquiry activity recorded yet.</p>}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
