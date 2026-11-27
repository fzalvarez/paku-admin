"use client";

// Reportes contables por mes (C-55): lo que se le entrega al contador. Cuentan solo el ambiente actual (prueba o
// producción); los rechazados no entran y los anulados van en cero.

import { useCallback, useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Stat, errorText } from "@/components/invoicing/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  downloadAccountingReport,
  listAccountingMonths,
  num,
  soles,
  type AccountingMonth,
  type AccountingReport,
} from "@/lib/services/invoicing";

const REPORTS: { key: AccountingReport; label: string; hint: string }[] = [
  { key: "resumen-totales", label: "Resumen de totales", hint: "Excel: por tipo y por día" },
  { key: "resumen-facturas", label: "Facturas", hint: "Excel: una fila por factura" },
  { key: "compendio-boletas", label: "PDF de boletas", hint: "ZIP" },
  { key: "compendio-facturas", label: "PDF de facturas", hint: "ZIP" },
  { key: "registro-ventas", label: "Registro de ventas", hint: "PLE 14.1 (txt) para SUNAT" },
];

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

export default function ReportesContablesPage() {
  const [months, setMonths] = useState<AccountingMonth[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setMonths(await listAccountingMonths());
    } catch (e) {
      setError(errorText(e, "No se pudieron cargar los meses."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function download(month: string, report: AccountingReport) {
    setBusy(`${month}-${report}`);
    setError("");
    try {
      await downloadAccountingReport(month, report);
    } catch (e) {
      setError(errorText(e, "No se pudo descargar el reporte."));
    } finally {
      setBusy("");
    }
  }

  const year = months.filter((m) => m.month.startsWith(String(new Date().getFullYear())));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Meses con comprobantes" value={months.length} />
        <Stat label="Comprobantes este año" value={year.reduce((s, m) => s + m.boletas + m.facturas, 0)} />
        <Stat label="Facturado este año" value={soles(year.reduce((s, m) => s + num(m.total), 0))} />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Card>
        <CardContent className="overflow-x-auto pt-4">
          {loading ? (
            <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
          ) : months.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">Todavía no hay comprobantes aceptados en este ambiente.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mes</TableHead>
                  <TableHead className="text-right">Boletas</TableHead>
                  <TableHead className="text-right">Facturas</TableHead>
                  <TableHead className="text-right">Anulados</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Descargar</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {months.map((m) => (
                  <TableRow key={m.month}>
                    <TableCell className="font-medium capitalize">{monthName(m.month)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.boletas}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.facturas}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.voided}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{soles(m.total)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {REPORTS.filter((r) => !(r.key === "compendio-boletas" && m.boletas === 0)
                          && !((r.key === "compendio-facturas" || r.key === "resumen-facturas") && m.facturas === 0)).map((r) => (
                          <Button key={r.key} size="sm" variant="outline" title={r.hint} disabled={!!busy}
                            onClick={() => download(m.month, r.key)}>
                            {busy === `${m.month}-${r.key}` ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                            {r.label}
                          </Button>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <p className="pt-3 text-xs text-muted-foreground">
            Los PDF se descargan de Intifact y pueden tardar si el mes tiene muchos comprobantes. El registro de ventas
            sigue el formato PLE 14.1; revísalo con el contador antes de presentarlo.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
