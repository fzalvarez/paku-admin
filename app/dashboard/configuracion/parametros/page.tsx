"use client";

// Parámetros generales (paku-backend C-35): datos de la empresa y valores por defecto de la plataforma. El
// formulario sale de las secciones que manda el backend; se guarda solo lo cambiado (PATCH, todo o nada).

import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { fmtDateTime } from "@/lib/orders";
import { cn } from "@/lib/utils";
import {
  getHcvetOperations,
  getIntegrationsStatus,
  getSettingChanges,
  getSettings,
  retryHcvetOperation,
  updateSettings,
  type GeneralSettings,
  type HcvetOperation,
  type IntegrationState,
  type IntegrationStatus,
  type SettingChange,
  type SettingField,
  type SettingValue,
} from "@/lib/services/settings";

// Tipos que se envían como número (amount = S/, p. ej. la comisión fija de Culqi)
const NUMERIC: string[] = ["percent", "int", "amount"];

const toText = (v: SettingValue) => (v == null ? "" : String(v));

export default function ParametrosPage() {
  const [data, setData] = useState<GeneralSettings | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const apply = (s: GeneralSettings) => {
    setData(s);
    setDraft(Object.fromEntries(s.sections.flatMap((sec) => sec.fields).map((f) => [f.key, toText(f.value)])));
  };

  useEffect(() => {
    getSettings().then(apply).catch((e) => setError(e instanceof Error ? e.message : "No se pudieron cargar los parámetros."));
  }, []);

  const fields = useMemo(() => data?.sections.flatMap((s) => s.fields) ?? [], [data]);
  const changed = fields.filter((f) => f.editable && draft[f.key] !== toText(f.value));

  async function save() {
    setSaving(true);
    setError("");
    setNotice("");
    const values: Record<string, SettingValue> = {};
    for (const f of changed) {
      const raw = draft[f.key].trim();
      values[f.key] =
        raw === "" ? null : f.type === "boolean" ? raw === "true" : NUMERIC.includes(f.type) ? Number(raw.replace(",", ".")) : raw;
    }
    try {
      apply(await updateSettings(values));
      setNotice("Cambios guardados.");
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron guardar los cambios.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Parámetros generales"
        description="Datos de la empresa y valores por defecto de la plataforma."
        action={
          <Button disabled={!changed.length || saving} onClick={save}>
            {saving ? "Guardando…" : changed.length ? `Guardar cambios (${changed.length})` : "Guardar cambios"}
          </Button>
        }
        className="mb-0"
      />

      {error && <p className="text-sm text-destructive">{error}</p>}
      {notice && !error && <p className="text-sm text-muted-foreground">{notice}</p>}
      {!data && !error && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {data?.updated_at && (
        <p className="text-xs text-muted-foreground">Último cambio: {fmtDateTime(data.updated_at)}</p>
      )}

      {data?.sections.map((s) => (
        <Card key={s.code}>
          <CardHeader>
            <CardTitle className="text-base">{s.title}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {s.fields.map((f) => (
              <FieldInput key={f.key} field={f} value={draft[f.key] ?? ""} onChange={(v) => setDraft((p) => ({ ...p, [f.key]: v }))} />
            ))}
            {s.code === "integrations" && (
              <div className="sm:col-span-2">
                <IntegrationsPanel refresh={refresh} keys={s.fields.map((f) => f.key)} labels={Object.fromEntries(s.fields.map((f) => [f.key, f.label]))} />
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// --- Integraciones (paku-backend feature 0029): estado de conexión y auditoría de los interruptores ---

const STATE_LABEL: Record<IntegrationState, string> = {
  ok: "Conectado",
  no_configurado: "Sin configurar",
  clave_rechazada: "Clave rechazada",
  no_disponible: "No disponible",
  error: "Error",
};

function StatusRow({ title, s }: { title: string; s: IntegrationStatus }) {
  return (
    <div className="rounded-md border p-3 text-sm space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{title}</span>
        <Badge variant={s.estado === "ok" ? "default" : s.estado === "no_configurado" ? "outline" : "destructive"}>
          {STATE_LABEL[s.estado] ?? s.estado}
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        Servidor: {s.host ?? "—"} · Clave: {s.clave_configurada ? "configurada" : "falta"}
        {s.plataforma ? ` · Plataforma: ${s.plataforma}` : ""}
      </p>
      {s.detalle && <p className="text-xs text-muted-foreground">{s.detalle}</p>}
    </div>
  );
}

const fmtFlag = (v: SettingValue) => (v === true ? "Encendido" : v === false ? "Apagado" : "Por defecto (apagado)");

function IntegrationsPanel({ refresh, keys, labels }: { refresh: number; keys: string[]; labels: Record<string, string> }) {
  const [status, setStatus] = useState<{ hcvet: IntegrationStatus; datosperu: IntegrationStatus } | null>(null);
  const [changes, setChanges] = useState<SettingChange[]>([]);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const keysParam = keys.join(",");

  async function check() {
    setChecking(true);
    setError("");
    try {
      setStatus(await getIntegrationsStatus());
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo consultar el estado.");
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    check();
  }, []);

  useEffect(() => {
    getSettingChanges(keysParam ? keysParam.split(",") : [], 10).then(setChanges).catch(() => setChanges([]));
  }, [refresh, keysParam]);

  return (
    <div className="space-y-3 border-t pt-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Estado de conexión</p>
        <Button size="sm" variant="outline" disabled={checking} onClick={check}>
          {checking ? "Probando…" : "Probar conexión"}
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {status && (
        <div className="grid gap-3 sm:grid-cols-2">
          <StatusRow title="HCVet" s={status.hcvet} />
          <StatusRow title="Datos Perú (consulta de DNI)" s={status.datosperu} />
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Las claves de API se configuran en el servidor y nunca se muestran aquí. Los cambios de estos interruptores se aplican sin reiniciar.
      </p>
      <div>
        <p className="text-sm font-medium mb-1">Últimos cambios</p>
        {changes.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sin cambios registrados.</p>
        ) : (
          <ul className="text-xs text-muted-foreground space-y-0.5">
            {changes.map((c) => (
              <li key={c.id}>
                {fmtDateTime(c.changed_at)} · {labels[c.key] ?? c.key}: {fmtFlag(c.old_value)} → {fmtFlag(c.new_value)}
                {c.changed_by ? ` · por ${c.changed_by.slice(0, 8)}` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <HcvetQueue />
    </div>
  );
}

// --- Cola de sincronización con HCVet: qué se encoló, qué se envió y qué falló (sin datos personales) ---

const QUEUE_FILTERS = ["", "pendiente", "bloqueado", "fallido", "conflicto", "sincronizado", "cancelado"];
const RETRYABLE = ["fallido", "conflicto", "bloqueado"];

function HcvetQueue() {
  const [estado, setEstado] = useState("");
  const [ops, setOps] = useState<HcvetOperation[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function load(filter = estado) {
    setError("");
    try {
      setOps(await getHcvetOperations(filter || undefined, 50));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar la cola.");
    }
  }

  useEffect(() => {
    load(estado);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);

  async function retry(id: string) {
    setBusy(id);
    try {
      await retryHcvetOperation(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo reintentar.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Cola de sincronización con HCVet</p>
        <div className="flex items-center gap-2">
          <select className="h-8 rounded-md border bg-background px-2 text-xs" value={estado} onChange={(e) => setEstado(e.target.value)}>
            {QUEUE_FILTERS.map((f) => <option key={f} value={f}>{f || "Todos los estados"}</option>)}
          </select>
          <Button size="sm" variant="outline" onClick={() => load()}>Actualizar</Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Con la integración apagada las operaciones se guardan y esperan; al encenderla se envían solas en menos de un minuto.
      </p>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {ops && ops.length === 0 && <p className="text-xs text-muted-foreground">Sin operaciones.</p>}
      {ops && ops.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="p-2">Creada</th>
                <th className="p-2">Entidad · tipo</th>
                <th className="p-2">Estado</th>
                <th className="p-2">Motivo / error</th>
                <th className="p-2">Intentos</th>
                <th className="p-2">Cliente</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {ops.map((o) => (
                <tr key={o.id} className="border-t align-top">
                  <td className="p-2 whitespace-nowrap">{fmtDateTime(o.creado_en)}</td>
                  <td className="p-2">{o.entidad} · {o.tipo}</td>
                  <td className="p-2">
                    <Badge variant={o.estado === "sincronizado" ? "default" : RETRYABLE.includes(o.estado) ? "destructive" : "outline"}>
                      {o.estado}
                    </Badge>
                  </td>
                  <td className="p-2 text-muted-foreground">
                    {o.motivo ?? "—"}
                    {o.ultimo_error ? ` · ${o.ultimo_error}` : ""}
                    {o.proximo_intento_en ? ` · próximo: ${fmtDateTime(o.proximo_intento_en)}` : ""}
                  </td>
                  <td className="p-2">{o.intentos}</td>
                  <td className="p-2 font-mono">{o.user_id.slice(0, 8)}</td>
                  <td className="p-2">
                    {RETRYABLE.includes(o.estado) && (
                      <Button size="sm" variant="outline" disabled={busy === o.id} onClick={() => retry(o.id)}>
                        {busy === o.id ? "…" : "Reintentar"}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const PLACEHOLDERS: Record<string, string> = {
  ruc: "20XXXXXXXXX",
  phone: "+51 9XX XXX XXX",
  email: "hola@paku.com.pe",
  time: "08:00",
};

function FieldInput({ field: f, value, onChange }: { field: SettingField; value: string; onChange: (v: string) => void }) {
  const changed = f.editable && value !== toText(f.value);
  if (f.type === "boolean") {
    const on = (value || toText(f.default)) === "true";
    return (
      <div className={cn("space-y-1.5 rounded-md p-2", changed && "bg-amber-50 ring-1 ring-amber-500")}>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={f.key}>{f.label}</Label>
          <Switch id={f.key} checked={on} disabled={!f.editable} onCheckedChange={(v) => onChange(v ? "true" : "false")} />
        </div>
        {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
      </div>
    );
  }
  if (f.type === "choice") {
    return (
      <div className="space-y-1.5">
        <Label>{f.label}</Label>
        <select
          className={cn("h-9 w-full rounded-md border bg-background px-2 text-sm", changed && "border-amber-500 bg-amber-50")}
          value={value || toText(f.default)}
          disabled={!f.editable}
          onChange={(e) => onChange(e.target.value)}
        >
          {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <Label>{f.label}</Label>
      <Input
        type={f.type === "time" ? "time" : f.type === "email" ? "email" : "text"}
        inputMode={NUMERIC.includes(f.type) ? "decimal" : undefined}
        value={value}
        disabled={!f.editable}
        placeholder={f.default != null ? `Por defecto: ${f.default}` : PLACEHOLDERS[f.type] ?? ""}
        className={changed ? "border-amber-500 bg-amber-50" : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
    </div>
  );
}
