"use client";

// Receta de un servicio o adicional (paku-backend C-34): la misma tabla que los precios — filas = tipo de
// pelaje (+ "Mestizo u otra raza"), columnas = tramos de peso. Cada celda tiene minutos de groomer y la
// cantidad de cada insumo. Se edita por capas (minutos, un insumo a la vez) y se guarda completa como la
// versión siguiente (PUT /admin/inventory/recipes/{id}). Costos, precio y margen los calcula el backend.

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  cellKey,
  listActiveRules,
  rulesToMatrix,
  tierLabel,
  type PriceConfig,
} from "@/lib/services/pricing";
import {
  getRecipe,
  getStockAvailability,
  minutesLabel,
  saveRecipe,
  soles,
  type Recipe,
  type RecipeCell,
  type RecipeCellInput,
  type StockAvailability,
  type Supply,
} from "@/lib/services/inventory";
import type { PriceTarget } from "@/components/pricing/PriceMatrixEditor";
import { cn } from "@/lib/utils";

/** Celda en edición: minutos y cantidad por insumo, como texto (lo que escribe el admin). */
type DraftCell = { labor: string; lines: Record<string, string> };
type Draft = Record<string, DraftCell>;

const LABOR = "labor";
const COST = "cost";
const AVAIL = "availability";

const qty = (n: number) => n.toLocaleString("es-PE", { maximumFractionDigits: 2 });

const num = (s: string | undefined) => (s == null || s.trim() === "" ? null : Number(s.replace(",", ".")));
const same = (a: number | null, b: number | null) =>
  a === b || (a != null && b != null && Math.abs(a - b) < 0.005);

function recipeToDraft(recipe: Recipe | null, config: PriceConfig): { draft: Draft; outside: RecipeCell[] } {
  const draft: Draft = {};
  const outside: RecipeCell[] = [];
  for (const c of recipe?.cells ?? []) {
    const tier = config.weight_tiers.findIndex((t) => same(t.weight_min, c.weight_min) && same(t.weight_max, c.weight_max));
    if (tier < 0 || !config.categories.some((k) => k.key === c.breed_category)) {
      outside.push(c);
      continue;
    }
    draft[cellKey(c.breed_category, tier)] = {
      labor: c.labor_minutes ? String(c.labor_minutes) : "",
      lines: Object.fromEntries(c.lines.map((l) => [l.supply_id, String(l.quantity)])),
    };
  }
  return { draft, outside };
}

function draftToCells(draft: Draft, config: PriceConfig): RecipeCellInput[] {
  const cells: RecipeCellInput[] = [];
  for (const c of config.categories) {
    config.weight_tiers.forEach((t, i) => {
      const d = draft[cellKey(c.key, i)];
      if (!d) return;
      const labor = num(d.labor) ?? 0;
      const lines = Object.entries(d.lines)
        .map(([supply_id, v]) => ({ supply_id, quantity: num(v) ?? 0 }))
        .filter((l) => l.quantity > 0);
      if (labor > 0 || lines.length > 0) {
        cells.push({ breed_category: c.key, weight_min: t.weight_min, weight_max: t.weight_max, labor_minutes: labor, lines });
      }
    });
  }
  return cells;
}

const signature = (draft: Draft, config: PriceConfig) => JSON.stringify(draftToCells(draft, config));

interface Props {
  config: PriceConfig;
  target: PriceTarget;
  targets: PriceTarget[];
  supplies: Supply[];
}

export function RecipeMatrixEditor({ config, target, targets, supplies }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [saved, setSaved] = useState<Draft>({});
  const [draft, setDraft] = useState<Draft>({});
  const [outside, setOutside] = useState<RecipeCell[]>([]);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [layers, setLayers] = useState<string[]>([]); // insumos de la receta (capas)
  const [layer, setLayer] = useState<string>(COST);
  const [addSupply, setAddSupply] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [saving, setSaving] = useState(false);
  const [avail, setAvail] = useState<StockAvailability | null>(null);

  const supplyById = useMemo(() => Object.fromEntries(supplies.map((s) => [s.id, s])), [supplies]);
  const availById = useMemo(() => Object.fromEntries((avail?.supplies ?? []).map((a) => [a.supply_id, a])), [avail]);
  // Disponible para vender (stock − lo vendido sin realizar); sin movimientos = 0
  const availableOf = (supplyId: string) => availById[supplyId]?.available ?? 0;
  const fallback = config.fallback_category;

  function apply(r: Recipe | null) {
    const { draft: d, outside: out } = recipeToDraft(r, config);
    setRecipe(r);
    setSaved(d);
    setDraft(d);
    setOutside(out);
    setLayers(Array.from(new Set(Object.values(d).flatMap((c) => Object.keys(c.lines)))));
  }

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [r, rules] = await Promise.all([getRecipe(target.id), listActiveRules(target.id)]);
      apply(r);
      setPrices(rulesToMatrix(rules, config).values);
      // La disponibilidad no bloquea la receta si falla
      getStockAvailability().then(setAvail).catch(() => setAvail(null));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la receta.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setNotice("");
    setLayer(COST);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.id]);

  // La disponibilidad cambia fuera de esta pantalla (compras en Movimientos, órdenes que se cierran): se vuelve a
  // pedir al regresar a la pestaña.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") getStockAvailability().then(setAvail).catch(() => {});
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const dirty = signature(draft, config) !== signature(saved, config);
  const invalid = Object.values(draft).some(
    (c) => [c.labor, ...Object.values(c.lines)].some((v) => { const n = num(v); return n != null && (Number.isNaN(n) || n < 0); }),
  );

  const valueOf = (k: string) => (layer === LABOR ? draft[k]?.labor : draft[k]?.lines[layer]) ?? "";
  const setValue = (k: string, v: string) =>
    setDraft((prev) => {
      const cell = prev[k] ?? { labor: "", lines: {} };
      return {
        ...prev,
        [k]: layer === LABOR ? { ...cell, labor: v } : { ...cell, lines: { ...cell.lines, [layer]: v } },
      };
    });

  // Copia el primer valor de la fila a las celdas vacías de esa fila (p. ej. el deslanado: mismo tiempo en todos los pesos)
  function fillRow(category: string) {
    const ks = config.weight_tiers.map((_, i) => cellKey(category, i));
    const first = ks.map(valueOf).find((v) => v.trim() !== "");
    if (!first) return;
    for (const k of ks) if (valueOf(k).trim() === "") setValue(k, first);
  }

  async function handleCopy() {
    const source = targets.find((t) => t.id === copyFrom);
    if (!source) return;
    try {
      const r = await getRecipe(source.id);
      if (!r || r.cells.length === 0) {
        setError(`«${source.name}» no tiene receta para copiar.`);
        return;
      }
      const { draft: d } = recipeToDraft(r, config);
      setDraft(d);
      setLayers(Array.from(new Set(Object.values(d).flatMap((c) => Object.keys(c.lines)))));
      setNotice(`Copiado de «${source.name}». Revisa y guarda.`);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo copiar.");
    }
  }

  function removeLayer(supplyId: string) {
    setDraft((prev) =>
      Object.fromEntries(Object.entries(prev).map(([k, c]) => {
        const lines = { ...c.lines };
        delete lines[supplyId];
        return [k, { ...c, lines }];
      })),
    );
    setLayers((p) => p.filter((id) => id !== supplyId));
    setLayer(LABOR);
  }

  async function handleSave() {
    if (outside.length > 0 && !window.confirm(`${outside.length} celda(s) con tramos que ya no están en la tabla se quitarán al guardar. ¿Continuar?`)) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      const r = await saveRecipe(target.id, target.type, draftToCells(draft, config));
      apply(r);
      setNotice(`Receta guardada como ${r.version_label}.`);
      setLayer(COST);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la receta.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-muted-foreground">Cargando receta…</p>;

  const savedCells: Record<string, RecipeCell> = {};
  for (const c of recipe?.cells ?? []) {
    const i = config.weight_tiers.findIndex((t) => same(t.weight_min, c.weight_min) && same(t.weight_max, c.weight_max));
    if (i >= 0) savedCells[cellKey(c.breed_category, i)] = c;
  }
  const pricedWithoutRecipe = Object.keys(prices).filter((k) => !savedCells[k]).length;
  const blockedCells = Object.entries(savedCells).filter(([, c]) => c.lines.some((l) => l.quantity > availableOf(l.supply_id) + 1e-6));
  const shortCells: Record<string, number> = {};
  for (const [, c] of blockedCells) {
    for (const l of c.lines) if (l.quantity > availableOf(l.supply_id) + 1e-6) shortCells[l.supply_id] = (shortCells[l.supply_id] ?? 0) + 1;
  }
  const available = supplies.filter((s) => s.is_active && !layers.includes(s.id));
  const groups = Array.from(new Set(targets.map((t) => t.group)));
  const layerSupply = layer !== LABOR && layer !== COST && layer !== AVAIL ? supplyById[layer] : null;
  // Insumos desactivados que la receta sigue usando: se siguen descontando al terminar el servicio (C-60)
  const inactiveInRecipe = layers.filter((id) => supplyById[id] && !supplyById[id].is_active);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>{recipe ? `Versión vigente ${recipe.version_label}` : "Todavía no tiene receta"}</span>
        {recipe?.labor_rate != null ? (
          <span>· mano de obra a {soles(recipe.labor_rate)} por hora de servicio</span>
        ) : (
          <span className="text-amber-700">· sin costo de groomer registrado: la mano de obra no se costea (ver Groomers)</span>
        )}
      </div>

      {inactiveInRecipe.length > 0 && (
        <Alert>
          <span className="font-semibold">Esta receta usa {inactiveInRecipe.length === 1 ? "un insumo desactivado" : "insumos desactivados"}: </span>
          {inactiveInRecipe.map((id) => `«${supplyById[id].name}» (${supplyById[id].sku})`).join(", ")}.{" "}
          Se siguen descontando al terminar el servicio y la tienda revisa su stock para vender. Quítalos con «Quitar … de la
          receta», agrega el insumo vigente con «Agregar insumo…» y guarda.
        </Alert>
      )}

      {outside.length > 0 && (
        <Alert>{outside.length} celda(s) de la receta usan tramos de peso que ya no están en la tabla de precios; se quitan al guardar.</Alert>
      )}

      {/* ── Capas: panel lateral (una vista por clic, sin filas de pestañas) ── */}
      <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label="Capas de la receta" className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <div className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
            <LayerTab active={layer === COST} onClick={() => setLayer(COST)}>Costo y margen</LayerTab>
            <LayerTab active={layer === LABOR} onClick={() => setLayer(LABOR)}>Minutos de groomer</LayerTab>
            <LayerTab active={layer === AVAIL} onClick={() => setLayer(AVAIL)}>
              <span>Disponibilidad</span>
              {avail && (blockedCells.length > 0
                ? <span className="shrink-0 rounded-full bg-red-100 px-1.5 text-xs text-red-700">{blockedCells.length} sin stock</span>
                : <span className="shrink-0 text-xs text-emerald-700">OK</span>)}
            </LayerTab>
            <p className="hidden px-3 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground lg:block">
              Insumos ({layers.length})
            </p>
            <span className="mx-1 w-px shrink-0 bg-border lg:hidden" aria-hidden />
            {layers.map((id) => (
              <LayerTab key={id} active={layer === id} onClick={() => setLayer(id)}
                title={`${supplyById[id]?.name ?? ""}${avail ? ` · disponible ${qty(availableOf(id))} ${supplyById[id]?.consumption_unit ?? ""}` : ""}`}>
                <span className="flex min-w-0 items-center gap-1.5">
                  {avail && <span className={cn("size-2 shrink-0 rounded-full", shortCells[id] ? "bg-red-500" : "bg-emerald-500")} aria-hidden />}
                  <span className={cn("truncate", supplyById[id] && !supplyById[id].is_active && "line-through")}>{supplyById[id]?.name ?? "Insumo"}</span>
                  {supplyById[id] && !supplyById[id].is_active && (
                    <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] font-semibold uppercase text-amber-800">Inactivo</span>
                  )}
                </span>
                <span className={cn("shrink-0 text-xs", shortCells[id] ? "font-semibold text-red-700" : "text-muted-foreground")}>
                  {avail ? `${qty(availableOf(id))} ${supplyById[id]?.consumption_unit ?? ""}` : supplyById[id]?.consumption_unit}
                </span>
              </LayerTab>
            ))}
          </div>
          <div className="mt-3 flex gap-2 lg:flex-col">
            <select className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm" value={addSupply} onChange={(e) => setAddSupply(e.target.value)}>
              <option value="">Agregar insumo…</option>
              {available.map((s) => <option key={s.id} value={s.id}>{s.sku} · {s.name}</option>)}
            </select>
            <Button
              size="sm"
              variant="outline"
              disabled={!addSupply}
              onClick={() => {
                setLayers((p) => [...p, addSupply]);
                setLayer(addSupply);
                setAddSupply("");
              }}
            >
              <Plus className="size-4" /> Agregar
            </Button>
          </div>
        </nav>

        <div className="min-w-0 space-y-4">
          {layer === AVAIL ? (
        <AvailabilityView
          config={config} cells={savedCells} prices={prices} avail={avail} supplyById={supplyById}
          availableOf={availableOf} isAddon={target.type === "addon"} dirty={dirty}
          onRefresh={() => getStockAvailability().then(setAvail).catch(() => setAvail(null))}
        />
      ) : layer === COST ? (
            <CostGrid config={config} cells={savedCells} prices={prices} fallback={fallback} pricedWithoutRecipe={pricedWithoutRecipe} dirty={dirty} igvPercent={recipe?.igv_percent ?? null} laborRate={recipe?.labor_rate ?? null} />
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-4 rounded-lg border bg-background p-3">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Copiar receta de</p>
                  <div className="flex items-center gap-2">
                    <select className="h-9 w-64 rounded-md border bg-background px-2 text-sm" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                      <option value="">Elige servicio o adicional</option>
                      {groups.map((g) => (
                        <optgroup key={g} label={g}>
                          {targets.filter((t) => t.group === g && t.id !== target.id).map((t) => (
                            <option key={t.id} value={t.id}>{t.type === "addon" ? `${t.name} (adicional)` : t.name}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <Button variant="outline" onClick={handleCopy} disabled={!copyFrom}>Copiar</Button>
                  </div>
                </div>
                {layerSupply && (
                  <Button variant="ghost" size="sm" onClick={() => removeLayer(layerSupply.id)}>
                    <Trash2 className="size-4" /> Quitar {layerSupply.name} de la receta
                  </Button>
                )}
                <p className="flex-1 text-xs text-muted-foreground">
                  {layer === LABOR
                    ? "Minutos que el groomer dedica al servicio en cada celda (estimado; se compara con el tiempo real)."
                    : `Cantidad de ${layerSupply?.name ?? "insumo"} en ${layerSupply?.consumption_unit ?? "su unidad"} por servicio.`}{" "}
                  Las celdas en gris no tienen precio en la tabla de precios.
                </p>
              </div>

              <div className="overflow-x-auto rounded-lg border bg-background">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-3 py-2 text-left font-medium">Tipo de pelaje</th>
                      {config.weight_tiers.map((t, i) => (
                        <th key={i} className="px-2 py-2 text-left font-medium whitespace-nowrap">{tierLabel(t)}</th>
                      ))}
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {config.categories.map((c) => (
                      <tr key={c.key} className={cn("border-b last:border-0", c.key === fallback && "bg-muted/30")}>
                        <td className="px-3 py-2 font-medium whitespace-nowrap">
                          {c.label}
                          {c.key === fallback && (
                            <span className="block text-xs font-normal text-muted-foreground">Mestizos sin manto y razas no listadas (sin respaldo: solo cotiza esta fila)</span>
                          )}
                        </td>
                        {config.weight_tiers.map((_, i) => {
                          const k = cellKey(c.key, i);
                          const v = valueOf(k);
                          const savedV = (layer === LABOR ? saved[k]?.labor : saved[k]?.lines[layer]) ?? "";
                          const n = num(v);
                          return (
                            <td key={i} className="px-2 py-1.5">
                              <Input
                                inputMode="decimal"
                                className={cn(
                                  "h-8 w-20 tabular-nums",
                                  prices[k] == null && "bg-muted/60",
                                  num(v) !== num(savedV) && "border-amber-500 bg-amber-50",
                                  n != null && (Number.isNaN(n) || n < 0) && "border-destructive",
                                )}
                                placeholder="—"
                                title={prices[k] == null ? "Sin precio en la tabla de precios" : `Precio ${soles(prices[k])}`}
                                value={v}
                                onChange={(e) => setValue(k, e.target.value)}
                                aria-label={`${c.label}, ${tierLabel(config.weight_tiers[i])}`}
                              />
                            </td>
                          );
                        })}
                        <td className="px-2 py-1.5">
                          <Button size="xs" variant="ghost" title="Copiar el primer valor de la fila a las celdas vacías" onClick={() => fillRow(c.key)}>
                            → fila
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {notice && !error && <p className="text-sm text-muted-foreground">{notice}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={handleSave} disabled={saving || (!dirty && outside.length === 0) || invalid}>
          {saving ? "Guardando…" : `Guardar como ${recipe ? `R${recipe.version + 1}` : "R1"}`}
        </Button>
        <Button variant="outline" disabled={!dirty || saving} onClick={() => apply(recipe)}>Descartar cambios</Button>
        {invalid && <span className="text-sm text-destructive">Hay valores no válidos.</span>}
        {dirty && !invalid && <span className="text-sm text-amber-700">Hay cambios sin guardar (celdas en amarillo).</span>}
      </div>
    </div>
  );
}

/** Cuántos servicios permite cada celda con lo disponible para vender, y qué insumo falta (lo que ve la tienda). */
function AvailabilityView({ config, cells, prices, avail, supplyById, availableOf, isAddon, dirty, onRefresh }: {
  config: PriceConfig;
  cells: Record<string, RecipeCell>;
  prices: Record<string, number>;
  avail: StockAvailability | null;
  supplyById: Record<string, Supply>;
  availableOf: (supplyId: string) => number;
  isAddon: boolean;
  dirty: boolean;
  onRefresh: () => void;
}) {
  if (!avail) return <p className="text-sm text-muted-foreground">No se pudo cargar la disponibilidad de insumos.</p>;
  const used = Array.from(new Set(Object.values(cells).flatMap((c) => c.lines.map((l) => l.supply_id))));
  const pending = avail.pending_orders;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border bg-background p-3 text-xs text-muted-foreground">
        <p className="max-w-3xl">
          <span className="font-medium text-foreground">Disponible = stock − lo reservado</span> por los {pending.length} servicios
          vendidos (pagados) que aún no se realizan. Si una celda pide más de lo disponible, la tienda muestra ese servicio
          «No disponible por ahora» para las mascotas de esa celda.
          {isAddon && " En un adicional también debe alcanzar el servicio base."}
          {dirty && <span className="text-amber-700"> Se calcula con la receta guardada (hay cambios sin guardar).</span>}
        </p>
        <Button size="sm" variant="outline" onClick={onRefresh}>Actualizar</Button>
      </div>

      {used.length > 0 && (
        <div className="overflow-x-auto rounded-lg border bg-background">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                <th className="px-3 py-2 font-medium">Insumo de la receta</th>
                <th className="px-3 py-2 text-right font-medium">Stock</th>
                <th className="px-3 py-2 text-right font-medium">Reservado</th>
                <th className="px-3 py-2 text-right font-medium">Disponible</th>
              </tr>
            </thead>
            <tbody>
              {used.map((id) => {
                const a = avail.supplies.find((x) => x.supply_id === id);
                const unit = supplyById[id]?.consumption_unit ?? "";
                const value = availableOf(id);
                return (
                  <tr key={id} className="border-b last:border-0">
                    <td className="px-3 py-2">
                      {supplyById[id]?.name ?? a?.name ?? "Insumo"}
                      <span className="ml-2 font-mono text-xs text-muted-foreground">{supplyById[id]?.sku ?? a?.sku}</span>
                      {supplyById[id] && !supplyById[id].is_active && <span className="ml-2 text-xs text-amber-700">(inactivo)</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{qty(a?.stock ?? 0)} {unit}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {qty(a?.committed ?? 0)} {unit}
                      {a?.committed_orders ? <span className="block text-xs text-muted-foreground">{a.committed_orders} servicios</span> : null}
                    </td>
                    <td className={cn("px-3 py-2 text-right font-medium tabular-nums", value <= 0 && "text-red-700")}>{qty(value)} {unit}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border bg-background">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-3 py-2 text-left font-medium">Tipo de pelaje</th>
              {config.weight_tiers.map((t, i) => (
                <th key={i} className="px-2 py-2 text-left font-medium whitespace-nowrap">{tierLabel(t)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {config.categories.map((c) => (
              <tr key={c.key} className="border-b last:border-0">
                <td className="px-3 py-2 font-medium whitespace-nowrap">{c.label}</td>
                {config.weight_tiers.map((_, i) => {
                  const k = cellKey(c.key, i);
                  const cell = cells[k];
                  const lines = (cell?.lines ?? []).filter((l) => l.quantity > 0);
                  if (lines.length === 0) {
                    return (
                      <td key={i} className={cn("px-2 py-2 text-xs text-muted-foreground", prices[k] == null && "bg-muted/40")}>
                        {prices[k] == null ? "—" : "Sin insumos"}
                      </td>
                    );
                  }
                  const missing = lines.filter((l) => l.quantity > availableOf(l.supply_id) + 1e-6);
                  const possible = Math.min(...lines.map((l) => Math.floor(Math.max(availableOf(l.supply_id), 0) / l.quantity + 1e-9)));
                  return (
                    <td key={i} className={cn("px-2 py-2 align-top text-xs", missing.length ? "bg-red-50 dark:bg-red-950/40" : possible <= 3 ? "bg-amber-50 dark:bg-amber-950/40" : "")}>
                      {missing.length ? (
                        <>
                          <span className="font-semibold text-red-700">No se vende</span>
                          {missing.map((l) => (
                            <span key={l.supply_id} className="block text-red-700">
                              Falta {supplyById[l.supply_id]?.name ?? "insumo"}: pide {qty(l.quantity)}, hay {qty(availableOf(l.supply_id))}
                            </span>
                          ))}
                        </>
                      ) : (
                        <span className={cn("font-medium", possible <= 3 ? "text-amber-700" : "text-emerald-700")}>
                          {possible} {possible === 1 ? "servicio" : "servicios"}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pending.length > 0 && (
        <details className="rounded-lg border bg-background p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            {pending.length} servicios vendidos sin realizar reservan insumos
          </summary>
          <p className="mt-2 text-xs text-muted-foreground">
            Si alguno ya se hizo o no se hará, ciérralo o cancélalo en Órdenes para liberar los insumos.
          </p>
          <ul className="mt-2 space-y-1 text-xs">
            {pending.map((o) => (
              <li key={o.order_id} className="flex flex-wrap gap-x-3">
                <span className="font-mono">{o.order_id.slice(0, 8)}</span>
                <span>creada {o.created_at.slice(0, 10)}</span>
                <span>{o.reserved_date ? `reservada para ${o.reserved_date}` : o.scheduled_at ? `programada ${o.scheduled_at.slice(0, 10)}` : "sin fecha"}</span>
                <span className="text-muted-foreground">{o.status} · {o.payment_status}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** `part` como % de `whole` (precio sin IGV), con un decimal. */
function pct(part: number, whole: number | null): string | null {
  if (whole == null || whole === 0) return null;
  return `${((part / whole) * 100).toLocaleString("es-PE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

function CostGrid({
  config, cells, prices, fallback, pricedWithoutRecipe, dirty, igvPercent, laborRate,
}: {
  config: PriceConfig;
  cells: Record<string, RecipeCell>;
  prices: Record<string, number>;
  fallback: string;
  pricedWithoutRecipe: number;
  dirty: boolean;
  igvPercent: number | null;
  laborRate: number | null;
}) {
  const igv = igvPercent != null ? `${igvPercent} %` : "el IGV";
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        <b>Costo</b> = insumos + minutos estimados de groomer a{" "}
        {laborRate != null ? `${soles(laborRate)}/h` : "su costo por hora"}. <b>Margen</b> = precio sin IGV (÷ 1 +{" "}
        {igv}) − costo. Los % son sobre el precio sin IGV.
        {dirty && " Muestra la versión guardada: guarda para recalcular."}
      </p>
      {pricedWithoutRecipe > 0 && (
        <Alert>
          {pricedWithoutRecipe} celda(s) tienen precio pero no receta: si la orden cae ahí no se descuentan insumos ni se costea la
          mano de obra (salvo que la fila «Mestizo u otra raza» tenga esa celda).
        </Alert>
      )}
      <div className="overflow-x-auto rounded-lg border bg-background">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-3 py-2 text-left font-medium">Tipo de pelaje</th>
              {config.weight_tiers.map((t, i) => (
                <th key={i} className="px-2 py-2 text-left font-medium whitespace-nowrap">{tierLabel(t)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {config.categories.map((c) => (
              <tr key={c.key} className={cn("border-b last:border-0", c.key === fallback && "bg-muted/30")}>
                <td className="px-3 py-2 font-medium whitespace-nowrap">{c.label}</td>
                {config.weight_tiers.map((_, i) => {
                  const k = cellKey(c.key, i);
                  const cell = cells[k];
                  const price = prices[k];
                  if (!cell) {
                    return (
                      <td key={i} className={cn("px-2 py-1.5 text-xs", price != null ? "text-amber-700" : "text-muted-foreground")}>
                        {price != null ? `Sin receta · ${soles(price)}` : "—"}
                      </td>
                    );
                  }
                  return (
                    <td
                      key={i}
                      className="px-2 py-1.5 align-top text-xs whitespace-nowrap"
                      title={[
                        `Insumos ${soles(cell.supplies_cost)}`,
                        `Mano de obra ${soles(cell.labor_cost)} (${minutesLabel(cell.labor_minutes)})`,
                        `Costo ${soles(cell.total_cost)}`,
                        cell.price != null && `Precio ${soles(cell.price)} · sin IGV ${soles(cell.price_without_igv)}`,
                        cell.margin != null && `Margen ${soles(cell.margin)} (${pct(cell.margin, cell.price_without_igv)} del precio sin IGV)`,
                      ].filter(Boolean).join("\n")}
                    >
                      <p className="text-sm font-semibold tabular-nums">
                        Costo {soles(cell.total_cost)}
                        {pct(cell.total_cost, cell.price_without_igv) && (
                          <span className="font-normal text-muted-foreground"> · {pct(cell.total_cost, cell.price_without_igv)}</span>
                        )}
                      </p>
                      <p className="text-muted-foreground tabular-nums">
                        Ins. {soles(cell.supplies_cost)} · {minutesLabel(cell.labor_minutes)}
                        {cell.labor_cost != null && ` (${soles(cell.labor_cost)})`}
                      </p>
                      {cell.margin != null ? (
                        <p className={cn("tabular-nums", cell.margin < 0 ? "text-red-600" : "text-emerald-700")}>
                          Margen {soles(cell.margin)} · <b>{pct(cell.margin, cell.price_without_igv)}</b>
                          <span className="block text-muted-foreground">de {soles(cell.price_without_igv)} s/IGV</span>
                        </p>
                      ) : (
                        <p className="text-muted-foreground">Sin precio</p>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Una capa de la receta. En pantallas anchas, fila de la lista lateral; en angostas, pastilla en una fila con scroll. */
function LayerTab({ active, onClick, title, children }: {
  active: boolean; onClick: () => void; title?: string; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex shrink-0 items-center justify-between gap-2 rounded-md px-3 py-1.5 text-left text-sm font-medium whitespace-nowrap",
        "lg:w-full lg:shrink",
        active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Alert({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{children}</div>;
}
