"use client";

// Registro de comprobantes (C-55): todas las boletas y facturas emitidas, con filtros y el detalle de cada una.

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { DocumentDialog } from "@/components/invoicing/DocumentDialog";
import { EnvBadge, Pager, Stat, StatusBadge, errorText, fmtDay, selectCls } from "@/components/invoicing/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DOC_TYPE_LABELS, listDocuments, soles, type DocType, type InvoiceDocument } from "@/lib/services/invoicing";

const PAGE_SIZE = 25;

const STATUS_OPTIONS = [
  { value: "", label: "Todos los estados" },
  { value: "ACEPTADO", label: "Aceptados" },
  { value: "PENDIENTE", label: "En curso (en cola, anulando…)" },
  { value: "FALLIDO", label: "Rechazados o con error" },
  { value: "ANULADO", label: "Anulados" },
];

export default function ComprobantesPage() {
  const [type, setType] = useState<DocType | "">("");
  const [status, setStatus] = useState("");
  const [environment, setEnvironment] = useState<"test" | "live" | "">("");
  const [q, setQ] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<InvoiceDocument[]>([]);
  const [total, setTotal] = useState(0);
  const [accepted, setAccepted] = useState<string | number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await listDocuments({ type, status, environment, q: q.trim(), date_from: dateFrom, date_to: dateTo,
        page, page_size: PAGE_SIZE });
      setItems(r.items);
      setTotal(r.total);
      setAccepted(r.accepted_amount);
    } catch (e) {
      setError(errorText(e, "No se pudieron cargar los comprobantes."));
    } finally {
      setLoading(false);
    }
  }, [type, status, environment, q, dateFrom, dateTo, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Comprobantes (con el filtro)" value={total} />
        <Stat label="Monto aceptado por SUNAT" value={soles(accepted)} />
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="min-w-56 flex-1">
            <Input placeholder="Cliente, documento o número (B001-12)" value={q} onChange={(e) => reset(setQ)(e.target.value)} />
          </div>
          <select className={selectCls} value={type} onChange={(e) => reset(setType)(e.target.value as DocType | "")}>
            <option value="">Boletas y facturas</option>
            <option value="BOLETA">Boletas</option>
            <option value="FACTURA">Facturas</option>
          </select>
          <select className={selectCls} value={status} onChange={(e) => reset(setStatus)(e.target.value)}>
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className={selectCls} value={environment} onChange={(e) => reset(setEnvironment)(e.target.value as "test" | "live" | "")}>
            <option value="">Prueba y producción</option>
            <option value="live">Producción</option>
            <option value="test">Prueba</option>
          </select>
          <label className="text-xs text-muted-foreground">
            Emitidos desde
            <Input type="date" value={dateFrom} onChange={(e) => reset(setDateFrom)(e.target.value)} />
          </label>
          <label className="text-xs text-muted-foreground">
            hasta
            <Input type="date" value={dateTo} onChange={(e) => reset(setDateTo)(e.target.value)} />
          </label>
          <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className="size-4" /> Actualizar</Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="overflow-x-auto">
          {loading ? (
            <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
          ) : error ? (
            <p className="py-8 text-sm text-red-600">{error}</p>
          ) : items.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">No hay comprobantes con este filtro.</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Emisión</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Concepto</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Estado SUNAT</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((d) => (
                    <TableRow key={d.id} className="cursor-pointer" onClick={() => setOpenId(d.id)}>
                      <TableCell className="whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold">{d.full_number}</span>{" "}
                        <EnvBadge environment={d.environment} />
                        <span className="block text-xs text-muted-foreground">{d.type === "BOLETA" ? "Boleta" : "Factura"}{d.automatic ? " · automática" : ""}</span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{fmtDay(d.issue_date)}</TableCell>
                      <TableCell>
                        <span className="font-medium">{d.customer_name}</span>
                        <span className="block text-xs text-muted-foreground">{DOC_TYPE_LABELS[d.customer_doc_type] ?? d.customer_doc_type} {d.customer_doc_number}</span>
                      </TableCell>
                      <TableCell className="text-xs">
                        {d.order_kind === "adjustment" ? "Ajuste por peso" : d.order_kind === "service" ? "Servicio" : "—"}
                        {d.pets && <span className="block text-muted-foreground">{d.pets}</span>}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{soles(d.total)}</TableCell>
                      <TableCell>
                        <StatusBadge status={d.status} />
                        {d.status === "ACEPTADO" && d.days_left_to_void > 0 && (
                          <span className="block text-[11px] text-muted-foreground">Anulable {d.days_left_to_void} d</span>
                        )}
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

      <DocumentDialog id={openId} onClose={() => setOpenId(null)} onChanged={load} />
    </div>
  );
}
