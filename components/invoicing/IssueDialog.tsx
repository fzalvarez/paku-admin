"use client";

// Emitir la boleta o factura de una orden pagada (C-55). Primero la vista previa (Intifact calcula número, IGV y
// total sin enviar nada a SUNAT); luego se emite con los mismos datos. En boletas, sin documento el backend usa el DNI
// del perfil o consumidor final (solo por debajo de S/ 700). La factura exige RUC.

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  ANONYMOUS_DOC,
  DOC_TYPE_LABELS,
  issueDocument,
  num,
  previewDocument,
  searchCustomers,
  soles,
  type CustomerDocType,
  type CustomerSuggestion,
  type DocType,
  type InvoiceDocumentDetail,
  type IssueInput,
  type PendingOrder,
  type Preview,
} from "@/lib/services/invoicing";
import { EnvBadge, StatusBadge, errorText, fmtDay, selectCls } from "./shared";

interface Form {
  type: DocType;
  doc_type: CustomerDocType;
  doc_number: string;
  name: string;
  address: string;
  email: string;
}

function initialForm(p: PendingOrder | null): Form {
  const hasDni = !!p && p.suggested_doc_number !== ANONYMOUS_DOC;
  return {
    type: "BOLETA",
    doc_type: "1",
    doc_number: hasDni ? p!.suggested_doc_number : "",
    name: p?.customer_name ?? "",
    address: "",
    email: p?.customer_email ?? "",
  };
}

function toInput(f: Form): IssueInput {
  const number = f.doc_number.trim();
  return {
    type: f.type,
    customer_doc_type: number ? f.doc_type : null,
    customer_doc_number: number || null,
    customer_name: f.name.trim() || null,
    customer_address: f.address.trim() || null,
    customer_email: f.email.trim() || null,
  };
}

export function IssueDialog({ pending, onClose, onIssued }: {
  pending: PendingOrder | null;
  onClose: () => void;
  onIssued: (doc: InvoiceDocumentDetail) => void;
}) {
  const [form, setForm] = useState<Form>(initialForm(null));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [issued, setIssued] = useState<InvoiceDocumentDetail | null>(null);
  const [busy, setBusy] = useState<"" | "preview" | "issue">("");
  const [error, setError] = useState("");
  const [suggestions, setSuggestions] = useState<CustomerSuggestion[]>([]);

  useEffect(() => {
    setForm(initialForm(pending));
    setPreview(null);
    setIssued(null);
    setError("");
    setSuggestions([]);
  }, [pending]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setPreview(null);
  };

  function setType(t: DocType) {
    setForm((f) => (t === "FACTURA"
      ? { ...f, type: t, doc_type: "6", doc_number: f.doc_type === "6" ? f.doc_number : "", name: f.doc_type === "6" ? f.name : "" }
      : { ...f, type: t }));
    setPreview(null);
  }

  async function lookup(q: string) {
    set("doc_number", q);
    if (q.trim().length < 2) return setSuggestions([]);
    try {
      const found = await searchCustomers(q.trim());
      setSuggestions(form.type === "FACTURA" ? found.filter((s) => s.doc_type === "6") : found);
    } catch {
      setSuggestions([]);
    }
  }

  function pick(s: CustomerSuggestion) {
    setForm((f) => ({
      ...f, doc_type: s.doc_type, doc_number: s.doc_number, name: s.name, address: s.address ?? f.address,
      email: s.email ?? f.email, type: s.doc_type === "6" ? f.type : "BOLETA",
    }));
    setSuggestions([]);
    setPreview(null);
  }

  async function runPreview() {
    if (!pending) return;
    setBusy("preview");
    setError("");
    try {
      setPreview(await previewDocument(pending.order_id, toInput(form)));
    } catch (e) {
      setError(errorText(e, "No se pudo calcular la vista previa."));
    } finally {
      setBusy("");
    }
  }

  async function issue() {
    if (!pending || !preview) return;
    const kind = form.type === "BOLETA" ? "la boleta" : "la factura";
    if (!window.confirm(`Se enviará ${kind} ${preview.number} por ${soles(preview.total)} a SUNAT. No se puede deshacer (solo anular). ¿Emitir?`)) return;
    setBusy("issue");
    setError("");
    try {
      const doc = await issueDocument(pending.order_id, toInput(form));
      setIssued(doc);
      onIssued(doc);
    } catch (e) {
      setError(errorText(e, "No se pudo emitir el comprobante."));
      setPreview(null);
    } finally {
      setBusy("");
    }
  }

  const anonymous = form.type === "BOLETA" && !form.doc_number.trim() && pending?.suggested_doc_number === ANONYMOUS_DOC;

  return (
    <Dialog open={!!pending} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Emitir comprobante</DialogTitle>
          <DialogDescription>
            {pending && `${pending.kind === "adjustment" ? "Ajuste por peso" : "Servicio"} · ${pending.customer_name}`
              + `${pending.pets ? ` · ${pending.pets}` : ""} · pagado ${soles(pending.total)}`}
          </DialogDescription>
        </DialogHeader>

        {issued ? (
          <div className="space-y-3 text-sm">
            <p className="rounded-md border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950/40">
              Se emitió {issued.type === "BOLETA" ? "la boleta" : "la factura"} <strong>{issued.full_number}</strong> por{" "}
              <strong>{soles(issued.total)}</strong>. Estado SUNAT: <StatusBadge status={issued.status} />
            </p>
            {issued.status !== "ACEPTADO" && (
              <p className="text-muted-foreground">
                {issued.status === "RECHAZADO" || issued.status === "ERROR"
                  ? `SUNAT no lo aceptó: ${issued.response_description ?? "sin detalle"}. La orden vuelve a «Por emitir».`
                  : "SUNAT responde en segundos o minutos; el estado se actualiza solo."}
              </p>
            )}
            <Button onClick={onClose}>Cerrar</Button>
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Comprobante</Label>
                <select className={`${selectCls} w-full`} value={form.type} onChange={(e) => setType(e.target.value as DocType)}>
                  <option value="BOLETA">Boleta de venta</option>
                  <option value="FACTURA">Factura (requiere RUC)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Documento del cliente</Label>
                <select
                  className={`${selectCls} w-full`}
                  value={form.doc_type}
                  disabled={form.type === "FACTURA"}
                  onChange={(e) => set("doc_type", e.target.value as CustomerDocType)}
                >
                  {(["1", "4", "7", "6"] as CustomerDocType[]).map((d) => <option key={d} value={d}>{DOC_TYPE_LABELS[d]}</option>)}
                </select>
              </div>
              <div className="relative space-y-1.5">
                <Label htmlFor="iss-doc">Número</Label>
                <Input
                  id="iss-doc"
                  value={form.doc_number}
                  autoComplete="off"
                  placeholder={form.type === "FACTURA" ? "RUC (11 dígitos) o razón social" : "Vacío: consumidor final o el DNI del perfil"}
                  onChange={(e) => lookup(e.target.value)}
                  onBlur={() => setTimeout(() => setSuggestions([]), 150)}
                />
                {suggestions.length > 0 && (
                  <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border bg-popover shadow-md">
                    {suggestions.map((s) => (
                      <li key={`${s.origin}-${s.id}-${s.doc_number}`}>
                        <button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onMouseDown={() => pick(s)}>
                          <span className="font-medium">{s.name}</span>
                          <span className="block text-xs text-muted-foreground">{DOC_TYPE_LABELS[s.doc_type]} {s.doc_number} · {s.detail}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="iss-name">{form.type === "FACTURA" ? "Razón social" : "Nombre"}</Label>
                <Input id="iss-name" value={form.name} onChange={(e) => set("name", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="iss-address">Dirección {form.type === "BOLETA" && "(opcional)"}</Label>
                <Input id="iss-address" value={form.address} onChange={(e) => set("address", e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="iss-email">Correo para enviarle el comprobante</Label>
                <Input id="iss-email" type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />
              </div>
            </div>
            {anonymous && (
              <p className="text-xs text-muted-foreground">
                El cliente no tiene DNI en su perfil: la boleta saldrá a consumidor final (00000000). Desde S/ 700 se exige el documento.
              </p>
            )}

            {preview && (
              <div className="space-y-2 rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">
                    {preview.type === "BOLETA" ? "Boleta" : "Factura"} {preview.number} <EnvBadge environment={preview.environment} />
                  </p>
                  <p className="text-xs text-muted-foreground">Fecha de emisión {fmtDay(preview.issue_date)}</p>
                </div>
                <p className="text-xs">
                  {DOC_TYPE_LABELS[preview.customer_doc_type]} {preview.customer_doc_number} · {preview.customer_name}
                  {preview.customer_address ? ` · ${preview.customer_address}` : ""}
                </p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Descripción</TableHead>
                      <TableHead className="text-right">Cant.</TableHead>
                      <TableHead className="text-right">P. unit.</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.lines.map((l, i) => (
                      <TableRow key={i}>
                        <TableCell>{l.description}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.quantity}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(l.unit_price).toFixed(2)}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(l.total).toFixed(2)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="ml-auto w-full max-w-xs space-y-0.5 text-right text-sm tabular-nums">
                  <p>Op. gravada: {soles(preview.taxable_amount)}</p>
                  <p>IGV: {soles(preview.igv)}</p>
                  <p className="font-semibold">Total: {soles(preview.total)}</p>
                  {preview.amount_in_words && <p className="text-xs text-muted-foreground">{preview.amount_in_words}</p>}
                </div>
              </div>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={runPreview} disabled={!!busy}>
                {busy === "preview" && <Loader2 className="size-4 animate-spin" />} {preview ? "Recalcular" : "Ver vista previa"}
              </Button>
              <Button onClick={issue} disabled={!preview || !!busy}>
                {busy === "issue" && <Loader2 className="size-4 animate-spin" />} Emitir {form.type === "BOLETA" ? "boleta" : "factura"}
              </Button>
            </div>
            {!preview && <p className="text-xs text-muted-foreground">La vista previa no envía nada a SUNAT. Se emite después de revisarla.</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
