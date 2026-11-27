"use client";

// Cierre mensual / P&L (C-56) con datos reales: ventas sin IGV (de los comprobantes), costo del servicio (insumos,
// mermas, mano de obra de receta y no utilizada, comisión de la pasarela), margen bruto y utilidad parcial. Cada línea
// lleva a su detalle (ventas, costeo por servicio, movimientos o groomers) para rastrear el importe hasta la orden o
// el movimiento. El mes de una venta es el del servicio realizado. Las reglas viven en el backend (feature 0024).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { OrderDetailSheet } from "@/components/orders/OrderDetailSheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadCsv } from "@/lib/csv";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { getMonthlyPnl, type LineStatus, type MonthlyPnl, type PnlLine } from "@/lib/services/finance";
import { cn } from "@/lib/utils";

type Detail = "sales" | "costs" | "movements" | "groomers" | "cancelled";

const DETAILS: { key: Detail; label: string }[] = [
  { key: "sales", label: "Ventas" },
  { key: "costs", label: "Costeo por servicio" },
  { key: "movements", label: "Movimientos de inventario" },
  { key: "groomers", label: "Groomers" },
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

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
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
  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState<MonthlyPnl | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Detail>("sales");
  const [movementFilter, setMovementFilter] = useState<"all" | "consumption" | "shrinkage">("all");
  const [orderId, setOrderId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    setLoading(true);
    setError("");
    try {
      setData(await getMonthlyPnl(month));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el P&L.");
    } finally {
      setLoading(false);
    }
  }, [month]);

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
    downloadCsv(`pnl-${data.period.month}.csv`, rows);
  }

  const lc = data?.labor_comparison;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cierre mensual / P&L"
        description="Resultado del mes con datos registrados. La venta y sus costos van al mes en que se realizó el servicio."
        action={
          <>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44" />
            <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className="size-4" /> Actualizar</Button>
            <Button variant="outline" onClick={exportCsv} disabled={!data}><Download className="size-4" /> CSV</Button>
          </>
        }
      />

      {loading && !data ? (
        <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
      ) : error ? (
        <p className="py-8 text-sm text-red-600">{error}</p>
      ) : data ? (
        <>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium capitalize text-foreground">{monthLabel(data.period.month)}</span>
            {data.period.is_open
              ? ` · Mes abierto: datos al ${day(data.period.cut)} (${data.period.days_elapsed} de ${data.period.days_in_month} días). Lo que se registre después aún puede cambiarlo.`
              : " · Mes completo. Las correcciones posteriores (inventario, costo del groomer) aún pueden cambiarlo."}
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
                    <span>{data.fee_card_percent ?? "—"} % / {data.fee_yape_percent ?? "—"} %</span>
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
