// Gastos operativos y vehículos. Espejo de paku-backend: app/modules/expenses/api/router.py (C-65).
// Tipos: único (en su fecha), mensual (cada mes hasta su fin) y anual (se reparte en 12 meses). El P&L usa el monto
// sin IGV; con período, `in_period` es lo que cada gasto aporta (mensual y anual repartidos por días).

import { apiFetch } from "@/lib/apiClient";
import { parseApiError } from "@/lib/apiHelpers";

export type ExpenseKind = "one_time" | "monthly" | "annual";

export interface CodeLabel {
  code: string;
  label: string;
  group?: string | null;
}

export interface ExpensesConfig {
  kinds: CodeLabel[];
  categories: CodeLabel[];
}

export interface Vehicle {
  id: string;
  name: string;
  plate: string | null;
  brand: string | null;
  model: string | null;
  year: number | null;
  is_active: boolean;
  notes: string | null;
  created_at: string;
}

export type VehicleInput = Partial<Pick<Vehicle, "name" | "plate" | "brand" | "model" | "year" | "is_active" | "notes">>;

export interface Expense {
  id: string;
  kind: ExpenseKind;
  kind_label: string;
  category: string;
  category_label: string;
  category_group: string;
  description: string;
  start_date: string;
  end_date: string | null;
  /** Hasta cuándo afecta (anual: 12 meses; mensual sin fin: null). */
  coverage_end: string | null;
  total_paid: number;
  igv_included: boolean;
  /** Sin IGV: por mes en el mensual; total en único y anual. */
  amount: number;
  in_period: number | null;
  vehicle_id: string | null;
  vehicle_name: string | null;
  supplier: string | null;
  document: string | null;
  notes: string | null;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
}

export interface ExpenseInput {
  kind?: ExpenseKind;
  category?: string;
  description?: string;
  start_date?: string;
  end_date?: string | null;
  total_paid?: number;
  igv_included?: boolean;
  vehicle_id?: string | null;
  supplier?: string | null;
  document?: string | null;
  notes?: string | null;
}

export interface ExpenseList {
  items: Expense[];
  total_in_period: number | null;
  by_category_amount: Record<string, number>;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(await parseApiError(res));
  return res.json() as Promise<T>;
}

const send = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const getExpensesConfig = async () => json<ExpensesConfig>(await apiFetch("/admin/expenses/config"));

export async function listExpenses(p: {
  date_from?: string; date_to?: string; category?: string; vehicle_id?: string; include_voided?: boolean;
}): Promise<ExpenseList> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== "" && v !== false) q.set(k, String(v));
  return json<ExpenseList>(await apiFetch(`/admin/expenses${q.size ? `?${q}` : ""}`));
}

export const createExpense = async (input: ExpenseInput) =>
  json<Expense>(await apiFetch("/admin/expenses", send("POST", input)));
export const updateExpense = async (id: string, input: ExpenseInput) =>
  json<Expense>(await apiFetch(`/admin/expenses/${id}`, send("PATCH", input)));
export const voidExpense = async (id: string, reason: string) =>
  json<Expense>(await apiFetch(`/admin/expenses/${id}/void`, send("POST", { reason })));

export const listVehicles = async () => json<Vehicle[]>(await apiFetch("/admin/vehicles"));
export const createVehicle = async (input: VehicleInput) =>
  json<Vehicle>(await apiFetch("/admin/vehicles", send("POST", input)));
export const updateVehicle = async (id: string, input: VehicleInput) =>
  json<Vehicle>(await apiFetch(`/admin/vehicles/${id}`, send("PATCH", input)));

export const soles = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
