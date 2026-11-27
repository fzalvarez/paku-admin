"use client";

// Series de comprobantes (C-55): B… para boletas y F… para facturas, una activa por tipo. El siguiente número es el
// mayor entre el correlativo inicial, el último emitido + 1 y el que propone Intifact: si la serie ya se usó en otro
// sistema, pon su último número + 1 como inicial.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { errorText, selectCls } from "@/components/invoicing/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createSeries, listSeries, updateSeries, type DocType, type Series } from "@/lib/services/invoicing";

export default function SeriesPage() {
  const [items, setItems] = useState<Series[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [type, setType] = useState<DocType>("BOLETA");
  const [code, setCode] = useState("B001");
  const [first, setFirst] = useState("1");
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setItems(await listSeries());
    } catch (e) {
      setError(errorText(e, "No se pudieron cargar las series."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function create() {
    setSaving(true);
    setError("");
    try {
      await createSeries({ type, series: code.trim().toUpperCase(), first_number: Number(first) || 1, is_active: true });
      setCode(type === "BOLETA" ? "B001" : "F001");
      setFirst("1");
      await load();
    } catch (e) {
      setError(errorText(e, "No se pudo crear la serie."));
    } finally {
      setSaving(false);
    }
  }

  async function change(s: Series, input: { first_number?: number; is_active?: boolean }) {
    setError("");
    try {
      await updateSeries(s.id, input);
      setEditing((p) => { const n = { ...p }; delete n[s.id]; return n; });
      await load();
    } catch (e) {
      setError(errorText(e, "No se pudo actualizar la serie."));
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle className="text-base">Nueva serie</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label>Tipo</Label>
              <select className={selectCls} value={type} onChange={(e) => {
                const t = e.target.value as DocType;
                setType(t);
                setCode(t === "BOLETA" ? "B001" : "F001");
              }}>
                <option value="BOLETA">Boletas</option>
                <option value="FACTURA">Facturas</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="se-code">Serie</Label>
              <Input id="se-code" className="w-28 font-mono uppercase" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="se-first">Primer número</Label>
              <Input id="se-first" className="w-32" type="number" min={1} value={first} onChange={(e) => setFirst(e.target.value)} />
            </div>
            <Button onClick={create} disabled={saving || code.trim().length !== 4}>
              {saving && <Loader2 className="size-4 animate-spin" />} Crear y activar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            4 caracteres: las boletas empiezan con B y las facturas con F. Activarla desactiva la otra serie del mismo
            tipo. Si la serie ya se usó en otro sistema, el primer número es su último número + 1.
          </p>
        </CardContent>
      </Card>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <Card>
        <CardContent className="overflow-x-auto pt-4">
          {loading ? (
            <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
          ) : items.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">Todavía no hay series. Crea una de boletas y una de facturas para emitir.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Serie</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead className="text-right">Emitidos</TableHead>
                  <TableHead className="text-right">Último</TableHead>
                  <TableHead>Primer número</TableHead>
                  <TableHead className="text-right">Siguiente</TableHead>
                  <TableHead>Activa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono font-semibold">{s.series}</TableCell>
                    <TableCell>{s.type === "BOLETA" ? "Boletas" : "Facturas"}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.issued}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.last_number ?? "—"}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Input
                          className="h-8 w-28"
                          type="number"
                          min={1}
                          value={editing[s.id] ?? String(s.first_number)}
                          onChange={(e) => setEditing((p) => ({ ...p, [s.id]: e.target.value }))}
                        />
                        {editing[s.id] !== undefined && Number(editing[s.id]) !== s.first_number && (
                          <Button size="sm" variant="outline" onClick={() => change(s, { first_number: Number(editing[s.id]) || 1 })}>Guardar</Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{s.next_number}</TableCell>
                    <TableCell>
                      <Switch checked={s.is_active} onCheckedChange={(v) => change(s, { is_active: v })} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <p className="pt-3 text-xs text-muted-foreground">
            Emitidos, último y siguiente cuentan solo el ambiente actual (prueba o producción). Intifact puede proponer
            un número mayor si la serie ya tiene comprobantes en tu cuenta.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
