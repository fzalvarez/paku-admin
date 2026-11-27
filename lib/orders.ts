// Orden tal como la devuelve paku-backend (OrderOut). Ver
// paku-backend/app/modules/orders/api/schemas.py.

import type { OrderStatus } from "./labels";
import { isYmd } from "./dates";

export type Order = {
  id: string;
  user_id?: string | null;
  status: OrderStatus;
  total_snapshot?: number | null;
  currency?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  groomer_id?: string | null;
  scheduled_at?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  // Cobro registrado a mano por un admin (C-63); null si se pagó por la app
  payment_note?: string | null;
  payment_registered_by?: string | null;
  payment_registered_at?: string | null;
  parent_order_id?: string | null; // presente solo en órdenes de ajuste (cargo extra por peso)
  hold_id?: string | null;
  // Día que reservó el cliente (YYYY-MM-DD). Pedido C-21; mientras no exista se lee de items_snapshot.
  reserved_date?: string | null;
  items_snapshot?: unknown;
  delivery_address_snapshot?: unknown;
  // Proceso del servicio (solo con status=in_service)
  service_step?: string | null;
  service_steps_log?: { step: string; started_at: string }[];
  addons_done?: { addon_id: string; done_at: string }[];
  // Parada saltada (status=skipped); se conserva si el admin la reprograma
  skip_reason?: string | null;
  skip_note?: string | null;
  skipped_at?: string | null;
  // Peso y cobro extra por diferencia (feature 0003-saldo-por-peso de paku-backend)
  declared_weight_kg?: number | null; // peso con que se cotizó
  measured_weight_kg?: number | null; // peso registrado en el servicio (groomer o admin)
  measured_weight_at?: string | null;
  extra_charge?: number | null; // monto a cobrar si el peso real da un precio mayor
  adjustment_order_id?: string | null; // cobro ya generado (orden de ajuste)
  // Recomendaciones, fotos previas y revisión del admin (C-29)
  review_status?: "pending" | "approved" | "rejected" | null;
  review_note?: string | null;
  reviewed_at?: string | null;
  requires_photos?: boolean;
  recommendation?: OrderRecommendation | null;
  // Tiempos de atención (C-32)
  departed_at?: string | null;
  completed_at?: string | null;
  // Campaña aplicada (paku-backend C-38): total_snapshot ya es el neto
  discount_amount?: number | null;
  campaign_id?: string | null;
};

export type OrderRecommendation = {
  version?: string;
  answers?: Record<string, string>;
  recommended_service_code?: string | null;
  service_rule_id?: string | null;
  chose_recommended?: boolean;
  addons?: { code: string; action: string; rule_id: string | null; selected: boolean }[];
  review_required?: boolean;
  review_rule_id?: string | null;
  review_text?: string | null;
  requires_photos?: boolean;
  photo_addons?: string[];
};

// El cliente indicó algo que requiere revisión previa (manto muy apelmazado) y falta aprobar.
export const needsReview = (o: Order) => o.review_status === "pending";

// Hay un monto extra por peso que el admin todavía no cobró.
export const hasPendingExtraCharge = (o: Order) => (o.extra_charge ?? 0) > 0 && !o.adjustment_order_id;

// Detalle de una parada: GET /orders/my-assignments/{id} (C-10). Lo usa el groomer y también
// acepta admin. Cualquiera de los tres bloques puede venir null si falta el dato.
export type StopPet = {
  id: string;
  name: string;
  species: string;
  breed_name?: string | null;
  weight_kg?: number | null; // peso declarado al comprar (el actual solo en órdenes antiguas)
  photo_url?: string | null;
  notes?: string | null;
  skin_sensitivity?: boolean | null;
  bath_behavior?: string | null;
  tolerates_drying?: boolean | null;
  tolerates_nail_clipping?: boolean | null;
  special_shampoo?: boolean | null;
};

// Línea de items_snapshot (copia del carrito al crear la orden).
export type OrderItem = {
  id: string;
  kind: "service_base" | "service_addon" | string;
  ref_id: string;
  name?: string | null;
  qty: number;
  unit_price: number;
  meta?: Record<string, unknown> | null;
};

// delivery_address_snapshot (copia de la dirección al crear la orden).
export type DeliveryAddress = {
  district_id?: string | null;
  address_line?: string | null;
  building_number?: string | null;
  apartment_number?: string | null;
  reference?: string | null;
  label?: string | null;
  lat?: number | null;
  lng?: number | null;
};

// GET /orders/{id}/photos (C-12). read_url es una URL firmada que vence.
export type OrderPhoto = {
  id: string;
  kind: "initial" | "final" | "incident" | string;
  read_url?: string | null;
  note?: string | null;
  created_at: string;
};

// GET /orders/{id}/delay-reports (C-14).
export type DelayReport = {
  id: string;
  order_id: string;
  groomer_id: string;
  delay_minutes: number;
  note?: string | null;
  created_at: string;
};

export type StopClient = {
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
};

export type StopService = {
  name?: string | null;
  addons: { id: string; name?: string | null }[];
};

export type StopDetail = Order & {
  pet: StopPet | null;
  client: StopClient | null;
  service: StopService | null;
};

export const fmtDateTime = (s?: string | null) => {
  if (!s) return "-";
  try {
    return new Date(s).toLocaleString("es", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return s;
  }
};

// Día que reservó el cliente al comprar (C-15): el cliente elige el día; la hora la pone el admin al
// asignar. `meta.scheduled_time` del carrito es un relleno y no se usa.
export const reservedDate = (o: Pick<Order, "reserved_date" | "items_snapshot">): string | null => {
  if (isYmd(o.reserved_date)) return o.reserved_date;
  const items = (Array.isArray(o.items_snapshot) ? o.items_snapshot : []) as OrderItem[];
  const raw = items.find((i) => i.kind === "service_base")?.meta?.scheduled_date;
  const ymd = typeof raw === "string" ? raw.slice(0, 10) : null;
  return isYmd(ymd) ? ymd : null;
};

// "jue 08/10/2026" a partir de un YYYY-MM-DD (sin zona horaria: es un día de calendario).
export const fmtYmd = (ymd?: string | null) => {
  if (!isYmd(ymd)) return "-";
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const weekday = date.toLocaleDateString("es", { weekday: "short", timeZone: "UTC" }).replace(".", "");
  return `${weekday} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
};

export const fmtTotal = (o: Pick<Order, "total_snapshot" | "currency">) =>
  o.total_snapshot != null ? `${o.total_snapshot} ${o.currency ?? ""}`.trim() : "-";

export const fmtMoney = (n: number, currency?: string | null) => `${n.toFixed(2)} ${currency ?? ""}`.trim();
