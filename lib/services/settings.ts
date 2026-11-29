// Parámetros generales. Espejo de paku-backend: app/modules/general_settings/api/router.py — /admin/settings (C-35).
// Una sola empresa: un valor por parámetro. Los de solo lectura (zona horaria, moneda, tiempo para pagar) no se cambian.

import { apiFetch } from "@/lib/apiClient";
import { parseApiError } from "@/lib/apiHelpers";

export type SettingValue = string | number | boolean | null;

export interface SettingField {
  key: string;
  label: string;
  type: "text" | "ruc" | "email" | "phone" | "time" | "percent" | "int" | "amount" | "choice" | "boolean" | "readonly";
  value: SettingValue;
  default: SettingValue;
  editable: boolean;
  help: string | null;
  min: number | null;
  max: number | null;
  /** Solo en `choice`. */
  options?: { value: string; label: string }[] | null;
}

export interface GeneralSettings {
  values: Record<string, SettingValue>;
  sections: { code: string; title: string; fields: SettingField[] }[];
  updated_at: string | null;
  updated_by: string | null;
}

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) throw new Error(await parseApiError(res));
  return res.json() as Promise<T>;
}

export const getSettings = () => getJson<GeneralSettings>("/admin/settings");

/** Cambia solo las claves enviadas; `null` vuelve al valor por defecto. Todo o nada. */
export const updateSettings = (values: Record<string, SettingValue>) =>
  getJson<GeneralSettings>("/admin/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ values }),
  });

// --- Integraciones (paku-backend feature 0029) ---

/** Un cambio auditado de la configuración. Valores nulos = valor por defecto. */
export interface SettingChange {
  id: number;
  key: string;
  old_value: SettingValue;
  new_value: SettingValue;
  changed_by: string | null;
  changed_at: string;
}

export const getSettingChanges = (keys: string[] = [], limit = 20) => {
  const q = new URLSearchParams({ limit: String(limit) });
  keys.forEach((k) => q.append("key", k));
  return getJson<SettingChange[]>(`/admin/settings/changes?${q}`);
};

/** ok | no_configurado | clave_rechazada | no_disponible | error */
export type IntegrationState = "ok" | "no_configurado" | "clave_rechazada" | "no_disponible" | "error";

/** Estado de conexión: host y si hay clave. El backend nunca devuelve la clave. */
export interface IntegrationStatus {
  servicio: "hcvet" | "datosperu";
  host: string | null;
  url_configurada: boolean;
  clave_configurada: boolean;
  estado: IntegrationState;
  detalle: string | null;
  plataforma?: string | null;
  integracion_activa?: boolean;
  dni_obligatorio?: boolean;
}

export const getIntegrationsStatus = () =>
  getJson<{ hcvet: IntegrationStatus; datosperu: IntegrationStatus }>("/admin/settings/integrations");

// --- Cola de sincronización con HCVet (paku-backend feature 0028: /admin/hcvet/operaciones) ---

/** Una operación de la cola. Sin datos personales: ids, estados y errores saneados. */
export interface HcvetOperation {
  id: string;
  user_id: string;
  entidad: "propietario" | "mascota" | "registro" | string;
  tipo: string;
  estado: "pendiente" | "sincronizando" | "sincronizado" | "fallido" | "conflicto" | "bloqueado" | "cancelado" | string;
  motivo: string | null;
  ultimo_error: string | null;
  intentos: number;
  reintentable: boolean;
  id_externo: string | null;
  proximo_intento_en: string | null;
  creado_en: string;
  actualizado_en: string;
  sincronizado_en: string | null;
}

export const getHcvetOperations = (estado?: string, limit = 50) => {
  const q = new URLSearchParams({ limit: String(limit) });
  if (estado) q.set("estado", estado);
  return getJson<HcvetOperation[]>(`/admin/hcvet/operaciones?${q}`);
};

/** Vuelve a encolar una operación fallida, en conflicto o bloqueada, con su misma clave de idempotencia. */
export const retryHcvetOperation = (id: string) =>
  getJson<HcvetOperation>(`/admin/hcvet/operaciones/${id}/reintentar`, { method: "POST" });
