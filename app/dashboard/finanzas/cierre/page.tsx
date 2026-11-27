"use client";

// Cierre mensual / P&L (C-56) con datos reales: ventas sin IGV (de los comprobantes), costo del servicio (insumos,
// mermas, mano de obra de receta y no utilizada, comisión de la pasarela), margen bruto y utilidad parcial. Cada línea
// lleva a su detalle (ventas, costeo por servicio, movimientos o groomers) para rastrear el importe hasta la orden o
// el movimiento. La venta va al día del servicio realizado. Período: hoy, un mes o un rango de fechas (en un rango o el
// mes en curso, el costo del groomer se prorratea por días). Las reglas viven en el backend (feature 0024).

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { OrderDetailSheet } from "@/components/orders/OrderDetailSheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadCsv } from "@/lib/csv";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { getMonthlyPnl, type LineStatus, type MonthlyPnl, type PnlLine, type PnlPeriod } from "@/lib/services/finance";
import { cn } from "@/lib/utils";

type Detail = "sales" | "costs" | "movements" | "groomers" | "expenses" | "cancelled";

const DETAILS: { key: Detail; label: string }[] = [
  { key: "sales", label: "Ventas" },
  { key: "costs", label: "Costeo por servicio" },
  { key: "movements", label: "Movimientos de inventario" },
  { key: "groomers", label: "Groomers" },
  { key: "expenses", label: "Gastos" },
  { key: "cancelled", label: "Pagadas y canceladas" },
];

// Línea → detalle que la explica (y filtro de movimientos)
const LINE_DETAIL: Record<string, { detail: Detail; movement?: "consumption" | "shrinkage" }> = {
  net_sales: { detail: "sales" },
  payment_fees: { detail: "sales" },
  supplies: { detail: "movements", movement: "consumption" },
  shrinkage: { detail: "movements", movement: "shrinkage" },
  labor: { detail: "costs" },
  unabsorbed_labor: { detail: "groomers" },
  operating_expenses: { detail: "expenses" },
};

const STATUS: Record<LineStatus, { label: string; cls: string }> = {
  real: { label: "Real", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  estimated: { label: "Estimado", cls: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  partial: { label: "Parcial", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  not_configured: { label: "No configurado", cls: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
};

const MOVEMENT_LABELS: Record<string, string> = { consumption: "Consumo", waste: "Merma", adjustment: "Ajuste" };
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre",
  "noviembre", "diciembre"];

const soles = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const mins = (n: number | null) => (n === null ? "—" : `${Math.round(n)} min`);
const short = (id: string) => id.slice(0, 8);
const monthLabel = (ym: string) => `${MESES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ym = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const fullDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function presets(): { key: string; label: string; period: PnlPeriod }[] {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return [
    { key: "today", label: "Hoy", period: { kind: "range", from: ymd(now), to: ymd(now) } },
    { key: "month", label: "Este mes", period: { kind: "month", month: ym(now) } },
    { key: "prev", label: "Mes anterior", period: { kind: "month", month: ym(prev) } },
  ];
}

const samePeriod = (a: PnlPeriod, b: PnlPeriod) =>
  a.kind === "month" ? b.kind === "month" && a.month === b.month : b.kind === "range" && a.from === b.from && a.to === b.to;

function periodTitle(p: MonthlyPnl["period"]): string {
  if (p.month) { const m = monthLabel(p.month); return m.charAt(0).toUpperCase() + m.slice(1); }
  if (p.start === p.end) return p.start === ymd(new Date()) ? `Hoy, ${fullDay(p.start)}` : fullDay(p.start);
  return `Del ${fullDay(p.start)} al ${fullDay(p.end)}`;
}

function StatusBadge({ status }: { status: LineStatus }) {
  const s = STATUS[status];
  return <span className={cn("inline-flex rounded px-1.5 py-0.5 text-xs font-medium", s.cls)}>{s.label}</span>;
}

function OrderLink({ id, onOpen }: { id: string; onOpen: (id: string) => void }) {
  return (
    <button type="button" className="font-mono text-xs text-primary underline-offset-2 hover:underline" onClick={() => onOpen(id)}>
      {short(id)}
    </button>
  );
}

export default function CierrePage() {
  const [period, setPeriod] = useState<PnlPeriod>(() => presets()[1].period);
  // Rango que se está escribiendo: se consulta cuando las dos fechas están completas y en orden
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [data, setData] = useState<MonthlyPnl | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Detail>("sales");
  const [movementFilter, setMovementFilter] = useState<"all" | "consumption" | "shrinkage">("all");
  const [orderId, setOrderId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await getMonthlyPnl(period));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el P&L.");
    } finally {
      setLoading(false);
    }
  }, [period]);

  function chooseRange(from: string, to: string) {
    setDraftFrom(from);
    setDraftTo(to);
    if (from && to && from <= to) setPeriod({ kind: "range", from, to });
  }

  useEffect(() => {
    load();
  }, [load]);

  const costByOrder = useMemo(() => new Map((data?.costs ?? []).map((c) => [c.order_id, c])), [data]);
  const saleByOrder = useMemo(() => new Map((data?.sales ?? []).map((s) => [s.order_id, s])), [data]);
  const groomerName = useMemo(() => new Map((data?.groomers ?? []).map((g) => [g.groomer_id, g.name])), [data]);
  const movements = (data?.movements ?? []).filter((m) =>
    movementFilter === "all" ? true
      : movementFilter === "consumption" ? m.type === "consumption"
        : m.type === "waste" || (m.type === "adjustment" && m.quantity < 0));

  function openLine(line: PnlLine) {
    const target = LINE_DETAIL[line.key];
    if (!target) return;
    setDetail(target.detail);
    setMovementFilter(target.movement ?? "all");
    document.getElementById("pnl-detalle")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function exportCsv() {
    if (!data) return;
    const rows: (string | number)[][] = [["Línea", "Importe (S/)", "Estado", "Nota"]];
    for (const l of data.lines) rows.push([l.label, l.amount ?? "", STATUS[l.status].label, l.note ?? ""]);
    rows.push([], ["Orden", "Tipo", "Día", "Cliente", "Total con IGV", "Venta sin IGV", "Origen", "Comprobante",
      "Comisión", "Insumos", "Min. receta", "Mano de obra receta", "Min. reales", "Mano de obra real"]);
    for (const s of data.sales) {
      const c = costByOrder.get(s.order_id);
      rows.push([s.order_id, s.kind === "service" ? "Servicio" : "Ajuste", s.day, s.customer ?? "", s.total, s.net,
        s.net_source === "document" ? "Comprobante" : "Estimada", s.document ?? "", s.fee, c?.supplies ?? "",
        c?.labor_minutes ?? "", c?.labor_cost ?? "", c?.real_minutes ?? "", c?.real_cost ?? ""]);
    }
    rows.push([], ["Movimiento", "Día", "Tipo", "Insumo", "Cantidad", "Costo unitario", "Costo", "Orden"]);
    for (const m of data.movements) {
      rows.push([m.code, m.day, MOVEMENT_LABELS[m.type], m.supply, m.quantity, m.unit_cost, m.cost, m.order_id ?? ""]);
    }
    downloadCsv(`pnl-${data.period.month ?? `${data.period.start}_${data.period.end}`}.csv`, rows);
  }

  const lc = data?.labor_comparison;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cierre mensual / P&L"
        description="Resultado del período con datos registrados. La venta y sus costos van al día en que se realizó el servicio."
        action={
          <>
            <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className="size-4" /> Actualizar</Button>
            <Button variant="outline" onClick={exportCsv} disabled={!data}><Download className="size-4" /> CSV</Button>
          </>
        }
      />

      {/* Período: atajos de un clic, un mes o un rango de fechas */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="flex flex-wrap gap-1">
            {presets().map((p) => (
              <Button key={p.key} size="sm" variant={samePeriod(period, p.period) ? "default" : "outline"}
                onClick={() => { setPeriod(p.period); setDraftFrom(""); setDraftTo(""); }}>
                {p.label}
              </Button>
            ))}
          </div>
          <label className="text-xs text-muted-foreground">
            Mes
            <Input type="month" className="w-44"
              value={period.kind === "month" ? period.month : ""}
              onChange={(e) => { if (e.target.value) { setPeriod({ kind: "month", month: e.target.value }); setDraftFrom(""); setDraftTo(""); } }} />
          </label>
          <span className="pb-2 text-xs text-muted-foreground">o</span>
          <label className="text-xs text-muted-foreground">
            Desde
            <Input type="date" className="w-40"
              value={draftFrom || (period.kind === "range" ? period.from : "")}
              onChange={(e) => chooseRange(e.target.value, draftTo || (period.kind === "range" ? period.to : ""))} />
          </label>
          <label className="text-xs text-muted-foreground">
            Hasta
            <Input type="date" className="w-40"
              value={draftTo || (period.kind === "range" ? period.to : "")}
              onChange={(e) => chooseRange(draftFrom || (period.kind === "range" ? period.from : ""), e.target.value)} />
          </label>
          {draftFrom && draftTo && draftFrom > draftTo && (
            <p className="pb-2 text-xs text-destructive">La fecha «Desde» debe ser anterior o igual a «Hasta».</p>
          )}
        </CardContent>
      </Card>

      {loading && !data ? (
        <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
      ) : error ? (
        <p className="py-8 text-sm text-red-600">{error}</p>
      ) : data ? (
        <>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{periodTitle(data.period)}</span>
            {data.period.is_open
              ? ` · Período en curso: datos al ${day(data.period.cut)} (${data.period.days_elapsed} de ${data.period.days_in_period} días). Lo que se registre después aún puede cambiarlo.`
              : ` · ${data.period.month ? "Mes completo" : `${data.period.days_in_period} días`}. Las correcciones posteriores (inventario, costo del groomer) aún pueden cambiarlo.`}
            {!data.period.month && " El costo del groomer se prorratea por los días del período."}
          </p>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader><CardTitle>Estado de resultados</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Concepto</TableHead>
                      <TableHead className="text-right">Importe</TableHead>
                      <TableHead>Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.lines.map((l) => {
                      const total = l.section === "margin" || l.section === "result" || l.key === "net_sales";
                      const sign = l.section === "cost" || l.section === "expense" ? "− " : "";
                      const clickable = !!LINE_DETAIL[l.key];
                      return (
                        <TableRow key={l.key} className={cn(total && "bg-muted/40")}>
                          <TableCell className={cn(l.section === "cost" || l.section === "expense" ? "pl-6" : "", total && "font-semibold")}>
                            {clickable ? (
                              <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => openLine(l)}>
                                {l.label}
                              </button>
                            ) : l.label}
                            {l.note && <span className="block text-xs font-normal text-muted-foreground">{l.note}</span>}
                          </TableCell>
                          <TableCell className={cn("text-right tabular-nums", total && "font-semibold",
                            l.amount !== null && l.amount < 0 && "text-red-600")}>
                            {l.amount === null ? "—" : `${sign}${soles(l.amount)}`}
                          </TableCell>
                          <TableCell><StatusBadge status={l.status} /></TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader><CardTitle className="text-base">Ventas del mes</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p className="flex justify-between"><span>Con IGV ({data.igv_percent} %)</span><span className="tabular-nums">{soles(data.sales_with_igv)}</span></p>
                  <p className="flex justify-between"><span>Descuentos (ya restados)</span><span className="tabular-nums">{soles(data.discounts)}</span></p>
                  <p className="flex justify-between"><span>Por cobrar ({data.receivable_orders.length})</span><span className="tabular-nums">{soles(data.receivable)}</span></p>
                  <p className="flex justify-between text-muted-foreground">
                    <span>Comisión tarjeta / Yape</span>
                    <span>
                      {data.fee_card_percent ?? "—"} %{data.fee_card_fixed ? ` + ${soles(data.fee_card_fixed)}` : ""} /{" "}
                      {data.fee_yape_percent ?? "—"} %{data.fee_yape_fixed ? ` + ${soles(data.fee_yape_fixed)}` : ""}
                    </span>
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Tiempo real vs receta</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  {lc && lc.services > 0 ? (
                    <>
                      <p className="text-xs text-muted-foreground">{lc.services} servicios con llegada y fin registrados</p>
                      <p className="flex justify-between"><span>Receta</span><span className="tabular-nums">{mins(lc.recipe_minutes)} · {soles(lc.recipe_cost)}</span></p>
                      <p className="flex justify-between"><span>Real</span><span className="tabular-nums">{mins(lc.real_minutes)} · {soles(lc.real_cost)}</span></p>
                      <p className={cn("flex justify-between font-medium", lc.variation > 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-400")}>
                        <span>{lc.variation > 0 ? "Costo de más" : "Ahorro"}</span>
                        <span className="tabular-nums">{soles(Math.abs(lc.variation))}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">Informativo: el P&L usa la receta. Sirve para ajustar los minutos.</p>
                    </>
                  ) : (
                    <p className="text-muted-foreground">Sin servicios con receta y tiempos registrados.</p>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Fuera del resultado</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p className="flex justify-between">
                    <span>Pagadas y canceladas ({data.cancelled_paid.length})</span>
                    <span className="tabular-nums">{soles(data.cancelled_paid.reduce((a, c) => a + c.total, 0))}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">Pendientes de reprogramar o reembolsar: no son venta.</p>
                  <p className="flex justify-between">
                    <span>Ajustes de entrada de inventario</span>
                    <span className="tabular-nums">{soles(data.entry_adjustments)}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">Sobrantes en el conteo: se informan y no restan del costo.</p>
                </CardContent>
              </Card>
            </div>
          </div>

          <Card id="pnl-detalle">
            <CardHeader className="space-y-3">
              <CardTitle>Detalle</CardTitle>
              <div className="flex flex-wrap gap-2">
                {DETAILS.map((d) => (
                  <Button key={d.key} size="sm" variant={detail === d.key ? "default" : "outline"}
                    onClick={() => { setDetail(d.key); setMovementFilter("all"); }}>
                    {d.label}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {detail === "sales" && (
                data.sales.length === 0 ? <p className="text-sm text-muted-foreground">Sin servicios realizados en el mes.</p> : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Orden</TableHead>
                        <TableHead>Día</TableHead>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Pago</TableHead>
                        <TableHead className="text-right">Con IGV</TableHead>
                        <TableHead className="text-right">Sin IGV</TableHead>
                        <TableHead>Comprobante</TableHead>
                        <TableHead className="text-right">Comisión</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.sales.map((s) => (
                        <TableRow key={s.order_id}>
                          <TableCell>
                            <OrderLink id={s.order_id} onOpen={setOrderId} />
                            <span className="block text-xs text-muted-foreground">{s.kind === "adjustment" ? "Ajuste por peso" : "Servicio"}</span>
                          </TableCell>
                          <TableCell>{day(s.day)}</TableCell>
                          <TableCell>
                            {s.customer ?? "—"}
                            {s.pets && <span className="block text-xs text-muted-foreground">{s.pets}</span>}
                          </TableCell>
                          <TableCell className="text-xs">
                            {s.paid ? (s.payment_method ? PAYMENT_METHOD_LABELS[s.payment_method] ?? s.payment_method : "Pagado")
                              : <span className="font-medium text-amber-700 dark:text-amber-400">Por cobrar</span>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{soles(s.total)}</TableCell>
                          <TableCell className="text-right tabular-nums">{soles(s.net)}</TableCell>
                          <TableCell className="text-xs">
                            {s.document ?? <span className="text-amber-700 dark:text-amber-400">Pendiente (estimada)</span>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{s.fee ? soles(s.fee) : "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )
              )}

              {detail === "costs" && (
                data.costs.length === 0 ? <p className="text-sm text-muted-foreground">Sin servicios realizados en el mes.</p> : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Orden</TableHead>
                        <TableHead>Groomer</TableHead>
                        <TableHead>Receta</TableHead>
                        <TableHead className="text-right">Insumos</TableHead>
                        <TableHead className="text-right">Receta</TableHead>
                        <TableHead className="text-right">Mano de obra</TableHead>
                        <TableHead className="text-right">Real</TableHead>
                        <TableHead className="text-right">Mano de obra real</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.costs.map((c) => (
                        <TableRow key={c.order_id}>
                          <TableCell>
                            <OrderLink id={c.order_id} onOpen={setOrderId} />
                            <span className="block text-xs text-muted-foreground">{saleByOrder.get(c.order_id)?.customer ?? ""}</span>
                          </TableCell>
                          <TableCell className="text-xs">
                            {c.groomer_id ? groomerName.get(c.groomer_id) ?? short(c.groomer_id) : "—"}
                            {c.labor_rate !== null && (
                              <span className="block text-muted-foreground">
                                {soles(c.labor_rate)}/h{c.labor_rate_source === "reference" ? " (referencia)" : ""}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">
                            {c.recipes.join(", ") || "—"}
                            {c.missing.length > 0 && <span className="block text-amber-700 dark:text-amber-400">Sin receta: {c.missing.join(", ")}</span>}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{soles(c.supplies)}</TableCell>
                          <TableCell className="text-right tabular-nums">{mins(c.labor_minutes)}</TableCell>
                          <TableCell className="text-right tabular-nums">{soles(c.labor_cost)}</TableCell>
                          <TableCell className="text-right tabular-nums">{mins(c.real_minutes)}</TableCell>
                          <TableCell className="text-right tabular-nums">{soles(c.real_cost)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )
              )}

              {detail === "movements" && (
                <>
                  <div className="mb-3 flex flex-wrap gap-2">
                    {([["all", "Todos"], ["consumption", "Consumos"], ["shrinkage", "Mermas y ajustes de salida"]] as const).map(([k, label]) => (
                      <Button key={k} size="sm" variant={movementFilter === k ? "secondary" : "ghost"} onClick={() => setMovementFilter(k)}>
                        {label}
                      </Button>
                    ))}
                  </div>
                  {movements.length === 0 ? <p className="text-sm text-muted-foreground">Sin movimientos.</p> : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Movimiento</TableHead>
                          <TableHead>Día</TableHead>
                          <TableHead>Tipo</TableHead>
                          <TableHead>Insumo</TableHead>
                          <TableHead className="text-right">Cantidad</TableHead>
                          <TableHead className="text-right">Costo</TableHead>
                          <TableHead>Orden</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {movements.map((m) => (
                          <TableRow key={m.id}>
                            <TableCell className="font-mono text-xs">
                              {m.code}
                              <span className="block font-sans text-muted-foreground">{m.reason}</span>
                            </TableCell>
                            <TableCell>{day(m.day)}</TableCell>
                            <TableCell>{MOVEMENT_LABELS[m.type]}{m.type === "adjustment" && (m.quantity < 0 ? " (salida)" : " (entrada)")}</TableCell>
                            <TableCell>{m.supply}</TableCell>
                            <TableCell className="text-right tabular-nums">{m.quantity.toLocaleString("es-PE")}</TableCell>
                            <TableCell className="text-right tabular-nums">{soles(m.cost)}</TableCell>
                            <TableCell>{m.order_id ? <OrderLink id={m.order_id} onOpen={setOrderId} /> : "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </>
              )}

              {detail === "groomers" && (
                data.groomers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin costo del groomer registrado para este mes (Groomers → Costo).</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Groomer</TableHead>
                        <TableHead className="text-right">Servicios</TableHead>
                        <TableHead className="text-right">Costo del mes</TableHead>
                        <TableHead className="text-right">Asignado a servicios</TableHead>
                        <TableHead className="text-right">No utilizado</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.groomers.map((g) => (
                        <TableRow key={g.groomer_id}>
                          <TableCell>{g.name}</TableCell>
                          <TableCell className="text-right tabular-nums">{g.services}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {soles(g.monthly_cost)}
                            {g.monthly_cost !== g.full_monthly_cost && (
                              <span className="block text-xs text-muted-foreground">de {soles(g.full_monthly_cost)} (prorrateado)</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{soles(g.assigned)}</TableCell>
                          <TableCell className={cn("text-right tabular-nums", g.unabsorbed < 0 && "text-red-600")}>{soles(g.unabsorbed)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )
              )}

              {detail === "expenses" && (
                data.expenses.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Sin gastos operativos en el período. Se registran en <Link href="/dashboard/finanzas/gastos" className="underline">Finanzas → Gastos</Link>.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Gasto</TableHead>
                        <TableHead>Tipo</TableHead>
                        <TableHead>Vehículo</TableHead>
                        <TableHead className="text-right">Monto sin IGV</TableHead>
                        <TableHead className="text-right">En el período</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.expenses.map((e) => (
                        <TableRow key={e.expense_id}>
                          <TableCell>{day(e.start_date)}</TableCell>
                          <TableCell>
                            {e.description}
                            <span className="block text-xs text-muted-foreground">{e.category_label}</span>
                          </TableCell>
                          <TableCell className="text-xs">
                            {e.kind === "one_time" ? "Único" : e.kind === "monthly" ? "Mensual" : "Anual (÷ 12)"}
                          </TableCell>
                          <TableCell className="text-xs">{e.vehicle ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {soles(e.amount)}{e.kind === "monthly" && <span className="block text-xs text-muted-foreground">por mes</span>}
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{soles(e.in_period)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )
              )}

              {detail === "cancelled" && (
                data.cancelled_paid.length === 0 ? <p className="text-sm text-muted-foreground">Sin órdenes pagadas y canceladas en el mes.</p> : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Orden</TableHead>
                        <TableHead>Cancelada</TableHead>
                        <TableHead>Cliente</TableHead>
                        <TableHead className="text-right">Cobrado</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.cancelled_paid.map((c) => (
                        <TableRow key={c.order_id}>
                          <TableCell><OrderLink id={c.order_id} onOpen={setOrderId} /></TableCell>
                          <TableCell>{day(c.day)}</TableCell>
                          <TableCell>{c.customer ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{soles(c.total)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      <OrderDetailSheet orderId={orderId} onClose={() => setOrderId(null)} onChanged={load} />
    </div>
  );
}
