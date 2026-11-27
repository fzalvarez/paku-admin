"use client";

// Detalle de un comprobante (C-55): el documento tal como se emitió, estado SUNAT, PDF / XML / CDR, actualizar el
// estado y anular (solo aceptados y hasta 7 días; después corresponde una nota de crédito).

import { useEffect, useState } from "react";
import { Download, FileText, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDateTime } from "@/lib/orders";
import {
  DOC_TYPE_LABELS,
  downloadDocumentFile,
  getDocument,
  num,
  openDocumentPdf,
  refreshDocument,
  soles,
  voidDocument,
  type InvoiceDocumentDetail,
} from "@/lib/services/invoicing";
import { EnvBadge, StatusBadge, errorText, fmtDay } from "./shared";

export function DocumentDialog({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged?: () => void }) {
  const [doc, setDoc] = useState<InvoiceDocumentDetail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!id) return;
    setDoc(null);
    setError("");
    setVoiding(false);
    setReason("");
    getDocument(id).then(setDoc).catch((e) => setError(errorText(e, "No se pudo cargar el comprobante.")));
  }, [id]);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e, "No se pudo completar la acción."));
    } finally {
      setBusy("");
    }
  }

  const refresh = () => run("refresh", async () => {
    setDoc(await refreshDocument(id!));
    onChanged?.();
  });

  const doVoid = () => run("void", async () => {
    if (!window.confirm(`Se pedirá a SUNAT anular ${doc!.full_number}. No se puede deshacer. ¿Anular?`)) return;
    setDoc(await voidDocument(id!, reason.trim()));
    setVoiding(false);
    onChanged?.();
  });

  const hasCdr = !!doc && ["ACEPTADO", "RECHAZADO", "ANULANDO", "ANULADO"].includes(doc.status);
  const final = !!doc && ["ACEPTADO", "ANULADO"].includes(doc.status);

  return (
    <Dialog open={!!id} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {doc ? `${doc.type === "BOLETA" ? "Boleta" : "Factura"} ${doc.full_number}` : "Comprobante"}
            {doc && <StatusBadge status={doc.status} />}
            {doc && <EnvBadge environment={doc.environment} />}
          </DialogTitle>
          <DialogDescription>
            {doc
              ? `Emitida el ${fmtDay(doc.issue_date)}${doc.automatic ? " · emisión automática" : ""}`
                + `${doc.order_kind ? ` · ${doc.order_kind === "adjustment" ? "ajuste por peso" : "servicio"}` : ""}`
              : "Cargando…"}
          </DialogDescription>
        </DialogHeader>

        {doc && (
          <div className="space-y-4 text-sm">
            <dl className="grid gap-x-6 gap-y-1 rounded-md border p-3 sm:grid-cols-2">
              <div><dt className="text-xs text-muted-foreground">Cliente</dt><dd className="font-medium">{doc.customer_name}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Documento</dt><dd>{DOC_TYPE_LABELS[doc.customer_doc_type] ?? doc.customer_doc_type} {doc.customer_doc_number}</dd></div>
              {doc.customer_address && <div><dt className="text-xs text-muted-foreground">Dirección</dt><dd>{doc.customer_address}</dd></div>}
              {doc.customer_email && (
                <div>
                  <dt className="text-xs text-muted-foreground">Correo</dt>
                  <dd>{doc.customer_email}{doc.customer_notified_at && <span className="text-xs text-muted-foreground"> · enviado {fmtDateTime(doc.customer_notified_at)}</span>}</dd>
                </div>
              )}
              {doc.pets && <div><dt className="text-xs text-muted-foreground">Mascota</dt><dd>{doc.pets}</dd></div>}
              {doc.order_id && <div><dt className="text-xs text-muted-foreground">Orden</dt><dd className="font-mono text-xs">{doc.order_id}</dd></div>}
            </dl>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Descripción</TableHead>
                  <TableHead className="text-right">Cant.</TableHead>
                  <TableHead className="text-right">Valor unit.</TableHead>
                  <TableHead className="text-right">P. unit.</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {doc.lines.map((l, i) => (
                  <TableRow key={i}>
                    <TableCell>{l.description}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.quantity}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(l.unit_value).toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(l.unit_price).toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(l.total).toFixed(2)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="ml-auto w-full max-w-xs space-y-0.5 text-right tabular-nums">
              <p>Op. gravada: {soles(doc.taxable_amount)}</p>
              <p>IGV: {soles(doc.igv)}</p>
              <p className="font-semibold">Total: {soles(doc.total)}</p>
              {doc.amount_in_words && <p className="text-xs text-muted-foreground">{doc.amount_in_words}</p>}
            </div>

            {(doc.response_description || doc.response_code) && (
              <p className="rounded-md bg-muted/50 px-3 py-2 text-xs">
                Respuesta SUNAT{doc.response_code ? ` (${doc.response_code})` : ""}: {doc.response_description ?? "—"}
              </p>
            )}
            {doc.void_reason && (
              <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                Anulación pedida el {fmtDay(doc.voided_on)}: {doc.void_reason}
                {doc.status === "ANULANDO" && " · esperando la respuesta de SUNAT."}
              </p>
            )}
            {doc.hash && <p className="break-all text-[11px] text-muted-foreground">Hash: {doc.hash}</p>}

            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run("pdf", () => openDocumentPdf(doc.id))}>
                <FileText className="size-4" /> PDF
              </Button>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run("ticket", () => openDocumentPdf(doc.id, "ticket80"))}>
                <FileText className="size-4" /> Ticket
              </Button>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run("xml", () => downloadDocumentFile(doc.id, "xml"))}>
                <Download className="size-4" /> XML
              </Button>
              <Button size="sm" variant="outline" disabled={!!busy || !hasCdr} onClick={() => run("cdr", () => downloadDocumentFile(doc.id, "cdr"))}>
                <Download className="size-4" /> CDR
              </Button>
              {!final && (
                <Button size="sm" variant="outline" disabled={!!busy} onClick={refresh}>
                  {busy === "refresh" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Actualizar estado
                </Button>
              )}
              {doc.status === "ACEPTADO" && doc.days_left_to_void > 0 && !voiding && (
                <Button size="sm" variant="destructive" disabled={!!busy} onClick={() => setVoiding(true)}>Anular</Button>
              )}
            </div>
            {doc.status === "ACEPTADO" && (
              <p className="text-xs text-muted-foreground">
                {doc.days_left_to_void > 0
                  ? `Se puede anular ante SUNAT por ${doc.days_left_to_void} día${doc.days_left_to_void === 1 ? "" : "s"} más.`
                  : "Pasó el plazo de 7 días para anular: corresponde una nota de crédito (todavía no disponible)."}
              </p>
            )}

            {voiding && (
              <div className="space-y-2 rounded-md border border-red-300 p-3 dark:border-red-800">
                <label htmlFor="void-reason" className="text-sm font-medium">Motivo de la anulación</label>
                <textarea
                  id="void-reason"
                  rows={2}
                  maxLength={250}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  placeholder="Por ejemplo: datos del cliente errados"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  {doc.type === "BOLETA" ? "Se anula con un resumen diario." : "Se anula con una comunicación de baja."} Al
                  quedar anulado, la orden vuelve a «Por emitir».
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="destructive" disabled={reason.trim().length < 3 || !!busy} onClick={doVoid}>
                    {busy === "void" && <Loader2 className="size-4 animate-spin" />} Confirmar anulación
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setVoiding(false)}>Cancelar</Button>
                </div>
              </div>
            )}
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
