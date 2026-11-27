"use client";

// Por emitir (C-55): órdenes pagadas (servicio o ajuste por peso), no canceladas, sin comprobante vigente y listas según
// el momento de emisión (por defecto, al realizarse el servicio). Cada una tiene «Pre-emisión» (resumen y emitir) y se
// pueden elegir varias para emitirlas juntas. Con la emisión automática activa, las que no necesitan datos del admin
// se emiten solas cada 10 minutos.

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { BatchIssueDialog } from "@/components/invoicing/BatchIssueDialog";
import { IssueDialog } from "@/components/invoicing/IssueDialog";
import { Pager, Stat, errorText, fmtDay } from "@/components/invoicing/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PAYMENT_METHOD_LABELS, orderStatusLabel } from "@/lib/labels";
import {
  ANONYMOUS_DOC,
  ISSUE_TRIGGER_LABELS,
  MAX_BATCH_ISSUE,
  listPending,
  num,
  soles,
  type IssueTrigger,
  type PendingOrder,
} from "@/lib/services/invoicing";

const PAGE_SIZE = 25;

export default function PorEmitirPage() {
  const [q, setQ] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<PendingOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [issuing, setIssuing] = useState<PendingOrder | null>(null);
  const [trigger, setTrigger] = useState<IssueTrigger | null>(null);
  // Elegidas para emitir juntas (se conservan al cambiar de página)
  const [selected, setSelected] = useState<Map<string, PendingOrder>>(new Map());
  const [batch, setBatch] = useState<PendingOrder[] | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await listPending({ q: q.trim(), date_from: dateFrom, date_to: dateTo, page, page_size: PAGE_SIZE });
      setItems(r.items);
      setTotal(r.total);
      setTrigger(r.issue_trigger);
    } catch (e) {
      setError(errorText(e, "No se pudieron cargar las órdenes por emitir."));
    } finally {
      setLoading(false);
    }
  }, [q, dateFrom, dateTo, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const withFailures = items.filter((i) => i.failed_attempts > 0).length;
  const needData = items.filter((i) => !i.auto_issuable).length;

  const selectable = items.filter((i) => i.auto_issuable);
  const allOnPage = selectable.length > 0 && selectable.every((i) => selected.has(i.order_id));
  const selectedTotal = [...selected.values()].reduce((a, o) => a + num(o.total), 0);
  const toggle = (p: PendingOrder, on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (on && next.size < MAX_BATCH_ISSUE) next.set(p.order_id, p);
      else if (!on) next.delete(p.order_id);
      return next;
    });
  const togglePage = (on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      for (const p of selectable) {
        if (on && next.size < MAX_BATCH_ISSUE) next.set(p.order_id, p);
        else if (!on) next.delete(p.order_id);
      }
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Órdenes por emitir" value={total} tone={total > 0 ? "warn" : undefined} />
        <Stat label="Necesitan datos del cliente" value={needData} hint="S/ 700 o más sin documento (en esta página)" />
        <Stat label="Con intento rechazado" value={withFailures} tone={withFailures > 0 ? "danger" : undefined} hint="En esta página" />
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="min-w-56 flex-1">
            <Input placeholder="Buscar por cliente, DNI o correo" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <label className="text-xs text-muted-foreground">
            Pagadas desde
            <Input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} />
          </label>
          <label className="text-xs text-muted-foreground">
            hasta
            <Input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} />
          </label>
          <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className="size-4" /> Actualizar</Button>
          <Button disabled={selected.size === 0} onClick={() => setBatch([...selected.values()])}>
            Emitir seleccionadas{selected.size > 0 && ` (${selected.size} · ${soles(selectedTotal)})`}
          </Button>
          {selected.size > 0 && (
            <Button variant="ghost" onClick={() => setSelected(new Map())}>Quitar selección</Button>
          )}
        </CardContent>
        {trigger && (
          <p className="px-6 pb-4 text-xs text-muted-foreground">
            Momento de emisión: <span className="font-medium">{ISSUE_TRIGGER_LABELS[trigger].toLowerCase()}</span>
            {trigger === "service"
              ? ": se listan los servicios realizados y pagados (y los ajustes de un servicio realizado)."
              : ": se listan las órdenes pagadas, aunque el servicio aún no se realice."}{" "}
            Se cambia en Configuración → Integraciones → Intifact. Para emitir varias juntas, marca las que no necesitan
            datos del cliente (hasta {MAX_BATCH_ISSUE}).
          </p>
        )}
      </Card>

      <Card>
        <CardContent className="overflow-x-auto">
          {loading ? (
            <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
          ) : error ? (
            <p className="py-8 text-sm text-red-600">{error}</p>
          ) : items.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">
              {trigger === "service"
                ? "No hay servicios realizados y pagados pendientes de comprobante."
                : "No hay órdenes pagadas pendientes de comprobante."}
            </p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        aria-label="Elegir todas las de esta página"
                        checked={allOnPage}
                        disabled={selectable.length === 0}
                        onChange={(e) => togglePage(e.target.checked)}
                      />
                    </TableHead>
                    <TableHead>Compra</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Concepto</TableHead>
                    <TableHead>Pago</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Boleta a</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((p) => (
                    <TableRow key={p.order_id}>
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`Elegir la orden de ${p.customer_name}`}
                          title={p.auto_issuable ? undefined : "Necesita el documento del cliente: emítela con Pre-emisión"}
                          checked={selected.has(p.order_id)}
                          disabled={!p.auto_issuable}
                          onChange={(e) => toggle(p, e.target.checked)}
                        />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{fmtDay(p.created_on)}</TableCell>
                      <TableCell>
                        <span className="font-medium">{p.customer_name}</span>
                        <span className="block text-xs text-muted-foreground">{p.customer_email ?? "—"}</span>
                      </TableCell>
                      <TableCell>
                        {p.kind === "adjustment" ? "Ajuste por peso" : "Servicio"}
                        {p.pets && <span className="block text-xs text-muted-foreground">{p.pets}</span>}
                        <span className="block text-xs text-muted-foreground">{orderStatusLabel(p.order_status)}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{p.payment_method ? PAYMENT_METHOD_LABELS[p.payment_method] ?? p.payment_method : "—"}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{soles(p.total)}</TableCell>
                      <TableCell className="text-xs">
                        {p.suggested_doc_number === ANONYMOUS_DOC
                          ? p.auto_issuable ? "Consumidor final" : <span className="font-medium text-amber-700 dark:text-amber-400">Falta documento</span>
                          : `DNI ${p.suggested_doc_number}`}
                        {p.last_error && <span className="block text-red-600">{p.last_error}</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" onClick={() => setIssuing(p)}>Pre-emisión</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
            </>
          )}
        </CardContent>
      </Card>

      <IssueDialog
        pending={issuing}
        onClose={() => setIssuing(null)}
        onIssued={() => {
          if (issuing) toggle(issuing, false);
          load();
        }}
      />
      <BatchIssueDialog
        orders={batch}
        onClose={() => setBatch(null)}
        onIssued={() => {
          setSelected(new Map());
          load();
        }}
      />
    </div>
  );
}
