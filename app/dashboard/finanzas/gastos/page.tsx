"use client";

// Gastos operativos y vehículos (paku-backend C-65). Los gastos son únicos (en su fecha), mensuales (cada mes hasta
// su fin) o anuales (se reparten en 12 meses); el P&L usa su parte del período sin IGV. «En el período» cuadra con la
// línea «Gastos operativos» del Cierre mensual / P&L. Las reglas viven en el backend (feature 0026).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Pencil, Plus, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  createExpense,
  createVehicle,
  getExpensesConfig,
  listExpenses,
  listVehicles,
  soles,
  updateExpense,
  updateVehicle,
  voidExpense,
  type Expense,
  type ExpenseInput,
  type ExpenseKind,
  type ExpenseList,
  type ExpensesConfig,
  type Vehicle,
  type VehicleInput,
} from "@/lib/services/expenses";
import { cn } from "@/lib/utils";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const selectCls = "h-9 rounded-md border bg-background px-2 text-sm";

function monthRange(offset = 0): [string, string] {
  const now = new Date();
  return [ymd(new Date(now.getFullYear(), now.getMonth() + offset, 1)),
    ymd(new Date(now.getFullYear(), now.getMonth() + offset + 1, 0))];
}

export default function GastosPage() {
  const [tab, setTab] = useState<"expenses" | "vehicles">("expenses");
  const [config, setConfig] = useState<ExpensesConfig | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleFilter, setVehicleFilter] = useState("");

  const loadVehicles = useCallback(() => listVehicles().then(setVehicles).catch(() => setVehicles([])), []);
  useEffect(() => {
    getExpensesConfig().then(setConfig).catch(() => setConfig(null));
    loadVehicles();
  }, [loadVehicles]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Gastos"
        description="Gastos operativos (únicos, mensuales o anuales) y vehículos. Su parte de cada período, sin IGV, va a «Gastos operativos» del P&L."
      />
      <div className="flex gap-1 border-b">
        {([["expenses", "Gastos"], ["vehicles", `Vehículos (${vehicles.length})`]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium",
              tab === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>
      {tab === "expenses" ? (
        <ExpensesTab config={config} vehicles={vehicles} vehicleFilter={vehicleFilter} setVehicleFilter={setVehicleFilter} />
      ) : (
        <VehiclesTab vehicles={vehicles} onChanged={loadVehicles}
          onShowExpenses={(id) => { setVehicleFilter(id); setTab("expenses"); }} />
      )}
    </div>
  );
}

// ─── Gastos ──────────────────────────────────────────────────────────────────

function ExpensesTab({ config, vehicles, vehicleFilter, setVehicleFilter }: {
  config: ExpensesConfig | null;
  vehicles: Vehicle[];
  vehicleFilter: string;
  setVehicleFilter: (v: string) => void;
}) {
  const [[from, to], setRange] = useState<[string, string]>(() => monthRange());
  const [category, setCategory] = useState("");
  const [withVoided, setWithVoided] = useState(false);
  const [data, setData] = useState<ExpenseList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Expense | "new" | null>(null);

  const load = useCallback(async () => {
    if (!from || !to || from > to) return;
    setLoading(true);
    setError("");
    try {
      setData(await listExpenses({ date_from: from, date_to: to, category, vehicle_id: vehicleFilter, include_voided: withVoided }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los gastos.");
    } finally {
      setLoading(false);
    }
  }, [from, to, category, vehicleFilter, withVoided]);

  useEffect(() => { load(); }, [load]);

  async function handleVoid(e: Expense) {
    const reason = window.prompt(`¿Anular «${e.description}»? Deja de contar en el P&L. Motivo:`);
    if (!reason || reason.trim().length < 3) return;
    try {
      await voidExpense(e.id, reason.trim());
      load();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "No se pudo anular.");
    }
  }

  const [thisFrom, thisTo] = monthRange();
  const [prevFrom, prevTo] = monthRange(-1);
  const byCat = Object.entries(data?.by_category_amount ?? {}).sort((a, b) => b[1] - a[1]);
  const catLabel = (code: string) => config?.categories.find((c) => c.code === code)?.label ?? code;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="flex gap-1">
            <Button size="sm" variant={from === thisFrom && to === thisTo ? "default" : "outline"} onClick={() => setRange([thisFrom, thisTo])}>Este mes</Button>
            <Button size="sm" variant={from === prevFrom && to === prevTo ? "default" : "outline"} onClick={() => setRange([prevFrom, prevTo])}>Mes anterior</Button>
          </div>
          <label className="text-xs text-muted-foreground">Desde
            <Input type="date" className="w-40" value={from} onChange={(e) => setRange([e.target.value, to])} />
          </label>
          <label className="text-xs text-muted-foreground">Hasta
            <Input type="date" className="w-40" value={to} onChange={(e) => setRange([from, e.target.value])} />
          </label>
          <label className="text-xs text-muted-foreground">Categoría
            <select className={cn(selectCls, "block w-56")} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Todas</option>
              {config?.categories.map((c) => <option key={c.code} value={c.code}>{c.group} · {c.label}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">Vehículo
            <select className={cn(selectCls, "block w-44")} value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)}>
              <option value="">Todos</option>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}{v.plate ? ` (${v.plate})` : ""}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 pb-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={withVoided} onChange={(e) => setWithVoided(e.target.checked)} /> Ver anulados
          </label>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className="size-4" /> Actualizar</Button>
            <Button onClick={() => setEditing("new")}><Plus className="size-4" /> Nuevo gasto</Button>
          </div>
        </CardContent>
      </Card>

      {data && (
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="rounded-lg border bg-background px-3 py-2">
            En el período (sin IGV): <span className="font-semibold">{soles(data.total_in_period)}</span>
          </span>
          {byCat.map(([code, amount]) => (
            <span key={code} className="rounded-lg border bg-muted/40 px-3 py-2 text-xs">
              {catLabel(code)}: <span className="font-medium">{soles(amount)}</span>
            </span>
          ))}
        </div>
      )}

      <Card>
        <CardContent className="overflow-x-auto pt-4">
          {loading && !data ? (
            <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
          ) : error ? (
            <p className="py-8 text-sm text-red-600">{error}</p>
          ) : !data || data.items.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">Sin gastos que afecten este período. Registra uno con «Nuevo gasto».</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Gasto</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Vehículo</TableHead>
                  <TableHead className="text-right">Pagado</TableHead>
                  <TableHead className="text-right">Sin IGV</TableHead>
                  <TableHead className="text-right">En el período</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((e) => (
                  <TableRow key={e.id} className={cn(e.voided_at && "opacity-60")}>
                    <TableCell className="whitespace-nowrap text-xs">
                      {day(e.start_date)}
                      {e.kind !== "one_time" && (
                        <span className="block text-muted-foreground">hasta {e.coverage_end ? day(e.coverage_end) : "sin fin"}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className={cn("font-medium", e.voided_at && "line-through")}>{e.description}</span>
                      <span className="block text-xs text-muted-foreground">
                        {e.category_group} · {e.category_label}{e.supplier ? ` · ${e.supplier}` : ""}{e.document ? ` · ${e.document}` : ""}
                      </span>
                      {e.voided_at && <span className="block text-xs text-red-600">Anulado: {e.void_reason}</span>}
                    </TableCell>
                    <TableCell className="text-xs">{e.kind_label}</TableCell>
                    <TableCell className="text-xs">{e.vehicle_name ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {soles(e.total_paid)}
                      <span className="block text-xs text-muted-foreground">{e.igv_included ? "con IGV" : "sin IGV"}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {soles(e.amount)}
                      {e.kind === "monthly" && <span className="block text-xs text-muted-foreground">por mes</span>}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{e.voided_at ? "—" : soles(e.in_period)}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {!e.voided_at && (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setEditing(e)}><Pencil className="size-4" /></Button>
                          <Button size="sm" variant="ghost" className="text-red-600" onClick={() => handleVoid(e)}>Anular</Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {editing && config && (
        <ExpenseDialog
          expense={editing === "new" ? null : editing}
          config={config}
          vehicles={vehicles.filter((v) => v.is_active || (editing !== "new" && v.id === editing.vehicle_id))}
          defaultVehicle={vehicleFilter}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}
    </div>
  );
}

function ExpenseDialog({ expense, config, vehicles, defaultVehicle, onClose, onSaved }: {
  expense: Expense | null;
  config: ExpensesConfig;
  vehicles: Vehicle[];
  defaultVehicle: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    kind: (expense?.kind ?? "one_time") as ExpenseKind,
    category: expense?.category ?? "",
    description: expense?.description ?? "",
    start_date: expense?.start_date ?? ymd(new Date()),
    end_date: expense?.end_date ?? "",
    total_paid: expense ? String(expense.total_paid) : "",
    igv_included: expense?.igv_included ?? true,
    vehicle_id: expense?.vehicle_id ?? defaultVehicle,
    supplier: expense?.supplier ?? "",
    document: expense?.document ?? "",
    notes: expense?.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const groups = useMemo(() => Array.from(new Set(config.categories.map((c) => c.group ?? ""))), [config]);
  const total = Number(f.total_paid.replace(",", "."));

  async function save() {
    setSaving(true);
    setError("");
    const input: ExpenseInput = {
      kind: f.kind, category: f.category, description: f.description.trim(), start_date: f.start_date,
      end_date: f.kind === "monthly" && f.end_date ? f.end_date : null, total_paid: total, igv_included: f.igv_included,
      vehicle_id: f.vehicle_id || null, supplier: f.supplier.trim() || null, document: f.document.trim() || null,
      notes: f.notes.trim() || null,
    };
    try {
      if (expense) await updateExpense(expense.id, input);
      else await createExpense(input);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el gasto.");
    } finally {
      setSaving(false);
    }
  }

  const hint = {
    one_time: "Cuenta completo en su fecha (p. ej. combustible, una reparación).",
    monthly: "Cuenta cada mes desde la fecha de inicio hasta la fecha de fin (vacía = sigue). Si cambia el precio, ponle fin y registra uno nuevo.",
    annual: "Se paga una vez y se reparte en 12 meses desde su fecha (p. ej. el dominio).",
  }[f.kind];

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{expense ? "Editar gasto" : "Nuevo gasto"}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-1">
            {config.kinds.map((k) => (
              <Button key={k.code} size="sm" variant={f.kind === k.code ? "default" : "outline"}
                onClick={() => set("kind", k.code as ExpenseKind)}>
                {k.label}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{hint}</p>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Categoría</span>
            <select className={cn(selectCls, "w-full")} value={f.category} onChange={(e) => set("category", e.target.value)}>
              <option value="">Elige una categoría</option>
              {groups.map((g) => (
                <optgroup key={g} label={g}>
                  {config.categories.filter((c) => c.group === g).map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Descripción</span>
            <Input value={f.description} maxLength={300} placeholder="p. ej. Grifo Primax, plan de internet Movistar"
              onChange={(e) => set("description", e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">{f.kind === "one_time" ? "Fecha" : "Desde"}</span>
              <Input type="date" value={f.start_date} onChange={(e) => set("start_date", e.target.value)} />
            </label>
            {f.kind === "monthly" && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Hasta (opcional)</span>
                <Input type="date" value={f.end_date} onChange={(e) => set("end_date", e.target.value)} />
              </label>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                {f.kind === "monthly" ? "Monto pagado por mes (S/)" : "Monto pagado (S/)"}
              </span>
              <Input inputMode="decimal" value={f.total_paid} onChange={(e) => set("total_paid", e.target.value)} />
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs">
              <input type="checkbox" checked={f.igv_included} onChange={(e) => set("igv_included", e.target.checked)} />
              El monto incluye IGV
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Vehículo (opcional)</span>
            <select className={cn(selectCls, "w-full")} value={f.vehicle_id} onChange={(e) => set("vehicle_id", e.target.value)}>
              <option value="">Ninguno</option>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}{v.plate ? ` (${v.plate})` : ""}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Proveedor (opcional)</span>
              <Input value={f.supplier} maxLength={200} onChange={(e) => set("supplier", e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Comprobante (opcional)</span>
              <Input value={f.document} maxLength={60} placeholder="F001-123" onChange={(e) => set("document", e.target.value)} />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Notas (opcional)</span>
            <Input value={f.notes} onChange={(e) => set("notes", e.target.value)} />
          </label>
          <p className="text-xs text-muted-foreground">
            No registres aquí el sueldo del groomer (ya está en el costo del servicio) ni insumos de inventario como agua o
            shampoo (se cuentan al consumirse).
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button onClick={save} disabled={saving || !f.category || !f.description.trim() || !(total > 0) || !f.start_date}>
              {saving ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── Vehículos ───────────────────────────────────────────────────────────────

function VehiclesTab({ vehicles, onChanged, onShowExpenses }: {
  vehicles: Vehicle[];
  onChanged: () => void;
  onShowExpenses: (vehicleId: string) => void;
}) {
  const [editing, setEditing] = useState<Vehicle | "new" | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setEditing("new")}><Plus className="size-4" /> Nuevo vehículo</Button>
      </div>
      <Card>
        <CardContent className="overflow-x-auto pt-4">
          {vehicles.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">Sin vehículos. Registra la van para ligarle sus gastos (combustible, mantenimiento, SOAT…).</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vehículo</TableHead>
                  <TableHead>Placa</TableHead>
                  <TableHead>Marca y modelo</TableHead>
                  <TableHead>Año</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {vehicles.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-medium">{v.name}</TableCell>
                    <TableCell className="font-mono text-xs">{v.plate ?? "—"}</TableCell>
                    <TableCell>{[v.brand, v.model].filter(Boolean).join(" ") || "—"}</TableCell>
                    <TableCell>{v.year ?? "—"}</TableCell>
                    <TableCell className="text-xs">{v.is_active ? "Activo" : "Inactivo"}</TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <Button size="sm" variant="outline" onClick={() => onShowExpenses(v.id)}>Ver gastos</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(v)}><Pencil className="size-4" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {editing && (
        <VehicleDialog vehicle={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); onChanged(); }} />
      )}
    </div>
  );
}

function VehicleDialog({ vehicle, onClose, onSaved }: { vehicle: Vehicle | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: vehicle?.name ?? "", plate: vehicle?.plate ?? "", brand: vehicle?.brand ?? "", model: vehicle?.model ?? "",
    year: vehicle?.year ? String(vehicle.year) : "", is_active: vehicle?.is_active ?? true, notes: vehicle?.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  async function save() {
    setSaving(true);
    setError("");
    const input: VehicleInput = {
      name: f.name.trim(), plate: f.plate.trim() || null, brand: f.brand.trim() || null, model: f.model.trim() || null,
      year: f.year ? Number(f.year) : null, is_active: f.is_active, notes: f.notes.trim() || null,
    };
    try {
      if (vehicle) await updateVehicle(vehicle.id, input);
      else await createVehicle(input);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el vehículo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{vehicle ? `Editar ${vehicle.name}` : "Nuevo vehículo"}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Nombre</span>
              <Input value={f.name} placeholder="Paku 01" onChange={(e) => set("name", e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Placa</span>
              <Input value={f.plate} placeholder="ABC-123" onChange={(e) => set("plate", e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Marca</span>
              <Input value={f.brand} onChange={(e) => set("brand", e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Modelo</span>
              <Input value={f.model} onChange={(e) => set("model", e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Año</span>
              <Input inputMode="numeric" value={f.year} onChange={(e) => set("year", e.target.value.replace(/\D/g, "").slice(0, 4))} />
            </label>
            <label className="flex items-center gap-2 pt-5 text-xs">
              <input type="checkbox" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} /> Activo
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Notas (opcional)</span>
            <Input value={f.notes} onChange={(e) => set("notes", e.target.value)} />
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
            <Button onClick={save} disabled={saving || !f.name.trim()}>{saving ? "Guardando…" : "Guardar"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
