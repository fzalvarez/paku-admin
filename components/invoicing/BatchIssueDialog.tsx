"use client";

// Emitir varias boletas a la vez (C-55): resumen de las órdenes elegidas, confirmación y resultado de cada una.
// Solo boletas con los datos del perfil (DNI o consumidor final por debajo de S/ 700), como la emisión automática;
// las que necesitan datos del cliente se emiten de a una con «Pre-emisión».

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { StatusBadge, errorText } from "@/components/invoicing/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  ANONYMOUS_DOC,
  issueBatch,
  num,
  soles,
  type IssueBatchItem,
  type PendingOrder,
} from "@/lib/services/invoicing";

export function BatchIssueDialog({ orders, onClose, onIssued }: {
  orders: PendingOrder[] | null;
  onClose: () => void;
  onIssued: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<IssueBatchItem[] | null>(null);

  useEffect(() => {
    setBusy(false);
    setError("");
    setResults(null);
  }, [orders]);

  if (!orders) return null;
  const total = orders.reduce((a, o) => a + num(o.total), 0);
  const byId = new Map(orders.map((o) => [o.order_id, o]));
  const issued = results?.filter((r) => r.ok).length ?? 0;

  async function issue() {
    if (!orders) return;
    if (!window.confirm(`Se enviarán ${orders.length} boletas por ${soles(total)} a SUNAT. No se puede deshacer (solo anular). ¿Emitir?`)) return;
    setBusy(true);
    setError("");
    try {
      const r = await issueBatch(orders.map((o) => o.order_id));
      setResults(r.items);
      onIssued();
    } catch (e) {
      setError(errorText(e, "No se pudo emitir."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{results ? "Resultado de la emisión" : "Emitir boletas seleccionadas"}</DialogTitle>
          <DialogDescription>
            {results
              ? `${issued} de ${results.length} enviadas a SUNAT.`
              : `${orders.length} ${orders.length === 1 ? "orden" : "órdenes"} · ${soles(total)}. Boletas con el DNI del perfil o a consumidor final; se emiten una a una y un error no detiene las demás.`}
          </DialogDescription>
        </DialogHeader>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Cliente</TableHead>
              <TableHead>Concepto</TableHead>
              <TableHead>Boleta a</TableHead>
              <TableHead className="text-right">Total</TableHead>
              {results && <TableHead>Resultado</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(results ?? orders.map((o) => ({ order_id: o.order_id }) as IssueBatchItem)).map((r) => {
              const o = byId.get(r.order_id);
              return (
                <TableRow key={r.order_id}>
                  <TableCell>{o?.customer_name ?? r.order_id}</TableCell>
                  <TableCell>
                    {o?.kind === "adjustment" ? "Ajuste por peso" : "Servicio"}
                    {o?.pets && <span className="block text-xs text-muted-foreground">{o.pets}</span>}
                  </TableCell>
                  <TableCell className="text-xs">
                    {o?.suggested_doc_number === ANONYMOUS_DOC ? "Consumidor final" : `DNI ${o?.suggested_doc_number ?? "—"}`}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{soles(o?.total)}</TableCell>
                  {results && (
                    <TableCell className="text-xs">
                      {r.ok && r.document ? (
                        <span className="flex flex-wrap items-center gap-1">
                          <CheckCircle2 className="size-4 text-emerald-600" />
                          {r.document.full_number} <StatusBadge status={r.document.status} />
                        </span>
                      ) : (
                        <span className="flex items-start gap-1 text-red-600">
                          <XCircle className="mt-0.5 size-4 shrink-0" /> {r.message ?? r.code ?? "No se emitió."}
                        </span>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          {results ? (
            <Button onClick={onClose}>Cerrar</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
              <Button onClick={issue} disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" />} Emitir {orders.length} {orders.length === 1 ? "boleta" : "boletas"}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
