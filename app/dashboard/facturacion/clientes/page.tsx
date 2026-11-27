"use client";

// Clientes de facturación (C-55): usuarios de la app con documento en su perfil y empresas con RUC, con su historial
// de comprobantes aceptados. Los datos del usuario se editan en su perfil; aquí solo se crean y editan empresas (una
// empresa nueva también se registra sola al emitirle una factura).

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Pager, errorText, fmtDay, selectCls } from "@/components/invoicing/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DOC_TYPE_LABELS,
  createCompany,
  listCustomers,
  soles,
  updateCompany,
  type CompanyInput,
  type DirectoryRow,
} from "@/lib/services/invoicing";

const PAGE_SIZE = 25;

export default function ClientesFacturacionPage() {
  const [q, setQ] = useState("");
  const [origin, setOrigin] = useState<"USER" | "COMPANY" | "">("");
  const [withDocs, setWithDocs] = useState(false);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<DirectoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<DirectoryRow | "new" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await listCustomers({ q: q.trim(), origin, with_documents: withDocs || undefined, page, page_size: PAGE_SIZE });
      setItems(r.items);
      setTotal(r.total);
    } catch (e) {
      setError(errorText(e, "No se pudieron cargar los clientes."));
    } finally {
      setLoading(false);
    }
  }, [q, origin, withDocs, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-4">
          <div className="min-w-56 flex-1">
            <Input placeholder="Nombre, razón social, DNI o RUC" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <select className={selectCls} value={origin} onChange={(e) => { setOrigin(e.target.value as typeof origin); setPage(1); }}>
            <option value="">Clientes y empresas</option>
            <option value="USER">Clientes de la app</option>
            <option value="COMPANY">Empresas (RUC)</option>
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withDocs} onChange={(e) => { setWithDocs(e.target.checked); setPage(1); }} />
            Solo con comprobantes
          </label>
          <Button onClick={() => setEditing("new")}><Plus className="size-4" /> Empresa</Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="overflow-x-auto">
          {loading ? (
            <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Cargando…</p>
          ) : error ? (
            <p className="py-8 text-sm text-red-600">{error}</p>
          ) : items.length === 0 ? (
            <p className="py-8 text-sm text-muted-foreground">No hay clientes con este filtro.</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Documento</TableHead>
                    <TableHead>Contacto</TableHead>
                    <TableHead className="text-right">Boletas</TableHead>
                    <TableHead className="text-right">Facturas</TableHead>
                    <TableHead className="text-right">Monto</TableHead>
                    <TableHead>Último</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((c) => (
                    <TableRow key={`${c.origin}-${c.id}`}>
                      <TableCell>
                        <span className="font-medium">{c.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {c.origin === "USER" ? "Cliente de la app" : `Empresa${c.trade_name ? ` · ${c.trade_name}` : ""}`}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{DOC_TYPE_LABELS[c.doc_type] ?? c.doc_type} {c.doc_number}</TableCell>
                      <TableCell className="text-xs">
                        {c.email ?? "—"}
                        {c.phone && <span className="block text-muted-foreground">{c.phone}</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{c.history.boletas}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.history.facturas}</TableCell>
                      <TableCell className="text-right tabular-nums">{soles(c.history.total)}</TableCell>
                      <TableCell className="whitespace-nowrap">{fmtDay(c.history.last)}</TableCell>
                      <TableCell className="text-right">
                        {c.origin === "COMPANY" && <Button size="sm" variant="outline" onClick={() => setEditing(c)}>Editar</Button>}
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

      <CompanyDialog row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
    </div>
  );
}

function CompanyDialog({ row, onClose, onSaved }: { row: DirectoryRow | "new" | null; onClose: () => void; onSaved: () => void }) {
  const isNew = row === "new";
  const [form, setForm] = useState<CompanyInput>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    if (row && row !== "new") {
      setForm({ ruc: row.doc_number, legal_name: row.name, trade_name: row.trade_name, address: row.address,
        email: row.email, phone: row.phone, notes: row.notes });
    } else {
      setForm({ ruc: "", legal_name: "" });
    }
  }, [row]);

  const set = (k: keyof CompanyInput, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const clean = (v?: string | null) => (v?.trim() ? v.trim() : null);

  async function save() {
    setSaving(true);
    setError("");
    try {
      const data: CompanyInput = { legal_name: form.legal_name?.trim(), trade_name: clean(form.trade_name),
        address: clean(form.address), email: clean(form.email), phone: clean(form.phone), notes: clean(form.notes) };
      if (isNew) await createCompany({ ...data, ruc: form.ruc?.trim() });
      else if (row) await updateCompany(row.id, data);
      onSaved();
    } catch (e) {
      setError(errorText(e, "No se pudo guardar la empresa."));
    } finally {
      setSaving(false);
    }
  }

  const fields: { key: keyof CompanyInput; label: string }[] = [
    { key: "legal_name", label: "Razón social" },
    { key: "trade_name", label: "Nombre comercial" },
    { key: "address", label: "Dirección fiscal" },
    { key: "email", label: "Correo de facturación" },
    { key: "phone", label: "Teléfono" },
    { key: "notes", label: "Notas" },
  ];

  return (
    <Dialog open={!!row} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isNew ? "Nueva empresa" : "Editar empresa"}</DialogTitle>
          <DialogDescription>Cliente con RUC para emitirle facturas.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="co-ruc">RUC</Label>
            <Input id="co-ruc" inputMode="numeric" maxLength={11} disabled={!isNew} value={form.ruc ?? ""}
              onChange={(e) => set("ruc", e.target.value.replace(/\D/g, ""))} />
          </div>
          {fields.map((f) => (
            <div key={f.key} className="space-y-1.5">
              <Label htmlFor={`co-${f.key}`}>{f.label}</Label>
              <Input id={`co-${f.key}`} value={form[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />
            </div>
          ))}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button onClick={save} disabled={saving || !form.legal_name?.trim() || (isNew && (form.ruc ?? "").length !== 11)}>
            {saving && <Loader2 className="size-4 animate-spin" />} Guardar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
