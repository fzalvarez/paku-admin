// Cierre mensual / P&L. Espejo de paku-backend: app/modules/finance/api/router.py — /admin/finance/pnl (C-56).
// Solo lectura. El mes de una venta es el del servicio realizado. Cada línea trae su estado: real, estimada (recetas,
// tarifas o %), parcial (faltan datos de una parte) o no configurada (importe null, nunca 0).

import { apiFetch } from "@/lib/apiClient";
import { parseApiError } from "@/lib/apiHelpers";

export type LineStatus = "real" | "estimated" | "partial" | "not_configured";
export type LineSection = "sales" | "cost" | "margin" | "expense" | "result";

export interface PnlLine {
  key: string;
  label: string;
  /** null = no configurado. */
  amount: number | null;
  status: LineStatus;
  section: LineSection;
  note: string | null;
  count: number | null;
}

export interface PnlSale {
  order_id: string;
  kind: "service" | "adjustment";
  parent_order_id: string | null;
  day: string;
  /** Con IGV. */
  total: number;
  discount: number;
  paid: boolean;
  payment_method: string | null;
  /** Sin IGV. */
  net: number;
  /** document = la del comprobante; estimated = total ÷ (1 + IGV), pendiente de boleta. */
  net_source: "document" | "estimated";
  document: string | null;
  customer: string | null;
  pets: string | null;
  fee: number;
}

export interface PnlServiceCost {
  order_id: string;
  groomer_id: string | null;
  supplies: number;
  labor_minutes: number | null;
  labor_rate: number | null;
  labor_rate_source: "groomer" | "reference" | null;
  labor_cost: number | null;
  missing: string[];
  /** Versión de receta usada: «Baño R2». */
  recipes: string[];
  real_minutes: number | null;
  real_cost: number | null;
}

export interface PnlMovement {
  id: string;
  code: string;
  day: string;
  type: "consumption" | "waste" | "adjustment";
  supply: string;
  quantity: number;
  unit_cost: number;
  /** Salida positiva; una entrada (ajuste) da negativo. */
  cost: number;
  order_id: string | null;
  reason: string;
}

export interface PnlGroomer {
  groomer_id: string;
  name: string;
  monthly_cost: number;
  full_monthly_cost: number;
  assigned: number;
  unabsorbed: number;
  services: number;
}

export interface MonthlyPnl {
  period: {
    /** AAAA-MM si se pidió un mes; null en un rango de fechas. */
    month: string | null;
    start: string;
    end: string;
    cut: string;
    is_open: boolean;
    days_in_period: number;
    days_in_month: number | null;
    days_elapsed: number;
  };
  igv_percent: number;
  fee_card_percent: number | null;
  fee_yape_percent: number | null;
  /** S/ por cobro (Culqi cobra % + un monto fijo por transacción). */
  fee_card_fixed: number;
  fee_yape_fixed: number;
  lines: PnlLine[];
  sales_with_igv: number;
  discounts: number;
  receivable: number;
  receivable_orders: string[];
  entry_adjustments: number;
  labor_comparison: {
    services: number;
    recipe_minutes: number;
    real_minutes: number;
    recipe_cost: number;
    real_cost: number;
    /** Real − receta: positivo = costó más de lo estimado. */
    variation: number;
  };
  cancelled_paid: { order_id: string; day: string; total: number; customer: string | null }[];
  sales: PnlSale[];
  costs: PnlServiceCost[];
  movements: PnlMovement[];
  groomers: PnlGroomer[];
  /** Gastos operativos del período (C-65). */
  expenses: {
    expense_id: string;
    kind: "one_time" | "monthly" | "annual";
    category: string;
    category_label: string;
    description: string;
    start_date: string;
    vehicle: string | null;
    amount: number;
    in_period: number;
  }[];
  income_tax_percent: number | null;
}

/** Un mes (AAAA-MM) o un rango de días (AAAA-MM-DD, ambos incluidos; «hoy» = desde y hasta hoy). */
export type PnlPeriod = { kind: "month"; month: string } | { kind: "range"; from: string; to: string };

export async function getMonthlyPnl(period: PnlPeriod): Promise<MonthlyPnl> {
  const q = period.kind === "month"
    ? `month=${encodeURIComponent(period.month)}`
    : `date_from=${encodeURIComponent(period.from)}&date_to=${encodeURIComponent(period.to)}`;
  const res = await apiFetch(`/admin/finance/pnl?${q}`);
  if (!res.ok) throw new Error(await parseApiError(res));
  return res.json() as Promise<MonthlyPnl>;
}
