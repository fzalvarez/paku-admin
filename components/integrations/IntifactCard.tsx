"use client";

// Intifact (paku-backend C-55): API key y secreto del webhook cifrados en el backend, RUC emisor, emisión automática,
// aviso por correo al cliente y prueba de conexión (lista las empresas de la cuenta: no emite nada).
// Reemplaza a Nubefact (C-47), que ya no se usa.

import Link from "next/link";
import { useEffect, useState } from "react";
import { ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { API_BASE } from "@/lib/apiClient";
import { fmtDateTime } from "@/lib/orders";
import { cn } from "@/lib/utils";
import {
  ISSUE_TRIGGER_LABELS,
  getIntifactIntegration,
  testIntifactConnection,
  updateIntifactIntegration,
  type IntifactIntegration,
  type InvoicingStatus,
  type IssueTrigger,
} from "@/lib/services/invoicing";

export const INVOICING_STATUS: Record<InvoicingStatus, { label: string; cls: string }> = {
  not_configured: { label: "Sin configurar", cls: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  disabled: { label: "Desactivado", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  active: { label: "Conectado", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  error: { label: "Con error", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};

interface Draft {
  enabled: boolean;
  api_key: string;
  company_ruc: string;
  webhook_secret: string;
  auto_issue: boolean;
  issue_trigger: IssueTrigger;
  email_customer: boolean;
}

const toDraft = (d: IntifactIntegration): Draft => ({
  enabled: d.enabled,
  api_key: "",
  company_ruc: d.company_ruc ?? "",
  webhook_secret: "",
  auto_issue: d.auto_issue,
  issue_trigger: d.issue_trigger,
  email_customer: d.email_customer,
});

const same = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((k) => a[k] === b[k]);

export function IntifactCard() {
  const [data, setData] = useState<IntifactIntegration | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  const apply = (d: IntifactIntegration) => {
    setData(d);
    setDraft(toDraft(d));
  };

  useEffect(() => {
    getIntifactIntegration()
      .then(apply)
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar la configuración de Intifact."));
  }, []);

  const dirty = !!data && !!draft && !same(draft, toDraft(data));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((p) => (p ? { ...p, [k]: v } : p));

  async function save() {
    if (!draft) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      apply(await updateIntifactIntegration({
        enabled: draft.enabled,
        api_key: draft.api_key.trim() || null,
        company_ruc: draft.company_ruc.trim() || null,
        webhook_secret: draft.webhook_secret.trim() || null,
        auto_issue: draft.auto_issue,
        issue_trigger: draft.issue_trigger,
        email_customer: draft.email_customer,
      }));
      setNotice("Configuración guardada.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la configuración.");
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    setError("");
    setNotice("");
    try {
      const r = await testIntifactConnection();
      if (r.ok) setNotice(r.message);
      else setError(`La prueba falló: ${r.message}`);
      apply(await getIntifactIntegration());
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo probar la conexión.");
    } finally {
      setTesting(false);
    }
  }

  const status = data ? INVOICING_STATUS[data.status] : null;
  const r = data?.readiness;

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ReceiptText className="size-5" />
          </div>
          <div>
            <CardTitle className="text-base">Facturación electrónica · Intifact</CardTitle>
            <p className="text-sm text-muted-foreground">Boletas y facturas electrónicas ante SUNAT de las órdenes pagadas.</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {data?.environment && (
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold",
              data.environment === "live"
                ? "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300"
                : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300")}>
              {data.environment === "live" ? "Producción" : "Pruebas (SUNAT beta)"}
            </span>
          )}
          {status && <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", status.cls)}>{status.label}</span>}
          <Button asChild size="sm" variant="outline">
            <Link href="/dashboard/facturacion">Ir a Facturación</Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!data && !error && <p className="text-sm text-muted-foreground">Cargando…</p>}
        {data && !data.encryption_ready && (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            El servidor no tiene la llave de cifrado (<code>CREDENTIALS_ENCRYPTION_KEY</code>): no se puede guardar la key.
          </p>
        )}

        {draft && data && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="if-key">API key</Label>
                <Input
                  id="if-key"
                  type="password"
                  autoComplete="new-password"
                  value={draft.api_key}
                  placeholder={data.api_key_mask ? `Guardada: ${data.api_key_mask}` : "fact_test_… o fact_live_…"}
                  onChange={(e) => set("api_key", e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Se crea en intifact.com/developer/api-keys. <strong>fact_test_</strong> emite en SUNAT beta (sin
                  valor fiscal); <strong>fact_live_</strong> en producción. Se guarda cifrada: vacía conserva la guardada.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="if-ruc">RUC emisor</Label>
                <Input
                  id="if-ruc"
                  inputMode="numeric"
                  maxLength={11}
                  value={draft.company_ruc}
                  placeholder={r?.company_ruc ?? "20…"}
                  onChange={(e) => set("company_ruc", e.target.value.replace(/\D/g, ""))}
                />
                <p className="text-xs text-muted-foreground">
                  En pruebas, el de la empresa sandbox que crea el portal. En producción, el de Paku
                  {r?.company_ruc ? ` (${r.company_ruc} en Parámetros generales)` : ""}.
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="if-secret">Secreto del webhook (opcional, planes de pago)</Label>
                <Input
                  id="if-secret"
                  type="password"
                  autoComplete="new-password"
                  value={draft.webhook_secret}
                  placeholder={data.webhook_secret_mask ? `Guardado: ${data.webhook_secret_mask}` : "El que muestra el portal una sola vez"}
                  onChange={(e) => set("webhook_secret", e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  En el portal de Intifact → Webhooks registra <code className="break-all">{API_BASE}{data.webhook_path}</code> con
                  los eventos <code>document.*</code> y <code>ticket.resolved</code>. Sin webhook, el estado SUNAT se
                  revisa solo cada 10 minutos.
                </p>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Momento de emisión</legend>
                <p className="text-xs text-muted-foreground">
                  Cuándo una orden pagada queda lista para emitir y aparece en «Por emitir». Siempre se puede emitir a
                  mano; la emisión automática emite en este mismo momento.
                </p>
                {(Object.keys(ISSUE_TRIGGER_LABELS) as IssueTrigger[]).map((t) => (
                  <label key={t} className="flex items-start gap-2 text-sm">
                    <input
                      type="radio"
                      name="if-trigger"
                      className="mt-1"
                      checked={draft.issue_trigger === t}
                      onChange={() => set("issue_trigger", t)}
                    />
                    <span>
                      {ISSUE_TRIGGER_LABELS[t]}
                      <span className="block text-xs text-muted-foreground">
                        {t === "service"
                          ? "La boleta sale con la fecha del servicio (contratado el 30/11 y realizado el 01/12 → boleta del 01/12). Los ajustes por peso, cuando su servicio está realizado."
                          : "La boleta sale apenas se confirma el pago, aunque el servicio sea otro día."}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <div className="flex items-start gap-3">
                <Switch id="if-auto" checked={draft.auto_issue} onCheckedChange={(v) => set("auto_issue", v)} />
                <div>
                  <Label htmlFor="if-auto">Emisión automática de boletas</Label>
                  <p className="text-xs text-muted-foreground">
                    Cada 10 minutos emite la boleta de las órdenes listas ({ISSUE_TRIGGER_LABELS[draft.issue_trigger].toLowerCase()})
                    con DNI en el perfil, o a consumidor final por debajo de S/ 700. Las demás quedan en «Por emitir».
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Switch id="if-mail" checked={draft.email_customer} onCheckedChange={(v) => set("email_customer", v)} />
                <div>
                  <Label htmlFor="if-mail">Enviar el comprobante al cliente</Label>
                  <p className="text-xs text-muted-foreground">Correo con el enlace al PDF cuando SUNAT lo acepta (usa el correo saliente).</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Switch id="if-enabled" checked={draft.enabled} onCheckedChange={(v) => set("enabled", v)} />
                <Label htmlFor="if-enabled">Integración activa</Label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button disabled={!dirty || saving} onClick={save}>{saving ? "Guardando…" : "Guardar"}</Button>
              <Button variant="outline" disabled={!data.configured || dirty || testing} onClick={test}>
                {testing ? "Probando…" : "Probar conexión"}
              </Button>
              {data.updated_at && <span className="text-xs text-muted-foreground">Último cambio: {fmtDateTime(data.updated_at)}</span>}
            </div>
            <p className="text-xs text-muted-foreground">
              {!data.configured
                ? "Guarda la API key y el RUC emisor para poder probar."
                : dirty
                  ? "Guarda los cambios antes de probar."
                  : "La prueba lista las empresas de tu cuenta y verifica el RUC emisor: no emite nada."}
            </p>
            {data.last_test_at && (
              <p className={cn("text-xs", data.last_test_ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
                Última prueba {fmtDateTime(data.last_test_at)}:{" "}
                {data.last_test_ok ? "conexión correcta." : `falló — ${data.last_test_error ?? "sin detalle"}`}
              </p>
            )}
            {r && (
              <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs sm:grid-cols-3">
                <p><span className="text-muted-foreground">Serie de boletas:</span> {r.boleta_series ?? <span className="text-destructive">falta</span>}</p>
                <p><span className="text-muted-foreground">Serie de facturas:</span> {r.factura_series ?? <span className="text-destructive">falta</span>}</p>
                <p><span className="text-muted-foreground">Clientes con DNI:</span> {r.customers_with_dni} de {r.customers}</p>
              </div>
            )}
          </>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}
        {notice && !error && <p className="text-sm text-muted-foreground">{notice}</p>}
      </CardContent>
    </Card>
  );
}
