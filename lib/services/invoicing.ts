// Facturación electrónica con Intifact. Espejo de paku-backend: app/modules/invoicing/api/router.py (C-55).
// - /admin/integrations/intifact: key y secreto del webhook cifrados (solo se ven enmascarados; vacíos conservan).
// - /admin/invoicing/*: series, pendientes de emitir, vista previa y emisión, registro, detalle, archivos, anulación,
//   clientes de facturación y reportes contables.
// Los montos llegan como texto (Decimal): usar `num()` para operar o mostrarlos.

import { apiFetch } from "@/lib/apiClient";
import { parseApiError } from "@/lib/apiHelpers";

export type Money = string | number;
export const num = (v: Money | null | undefined) => Number(v ?? 0);
export const soles = (v: Money | null | undefined) =>
  `S/ ${num(v).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type InvoicingStatus = "not_configured" | "disabled" | "active" | "error";
/** Cuándo una orden pagada queda lista para emitir: al realizarse el servicio (por defecto) o al confirmarse el pago. */
export type IssueTrigger = "service" | "payment";
export const ISSUE_TRIGGER_LABELS: Record<IssueTrigger, string> = {
  service: "Al realizarse el servicio",
  payment: "Al confirmarse el pago",
};
export type DocType = "BOLETA" | "FACTURA";
/** Catálogo SUNAT 06: 1 DNI, 4 carné de extranjería, 6 RUC, 7 pasaporte. */
export type CustomerDocType = "1" | "4" | "6" | "7";

export const DOC_TYPE_LABELS: Record<string, string> = { "1": "DNI", "4": "CE", "6": "RUC", "7": "Pasaporte" };
export const ANONYMOUS_DOC = "00000000";

export interface InvoicingReadiness {
  company_ruc: string | null;
  company_name: string | null;
  company_legal_name: string | null;
  igv_percent: number;
  customers: number;
  customers_with_dni: number;
  boleta_series: string | null;
  factura_series: string | null;
}

export interface IntifactIntegration {
  enabled: boolean;
  configured: boolean;
  api_url: string;
  api_key_mask: string | null;
  environment: "test" | "live" | null;
  company_ruc: string | null;
  webhook_secret_mask: string | null;
  webhook_path: string;
  auto_issue: boolean;
  issue_trigger: IssueTrigger;
  email_customer: boolean;
  status: InvoicingStatus;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_test_error: string | null;
  encryption_ready: boolean;
  updated_at: string | null;
  updated_by: string | null;
  readiness: InvoicingReadiness;
}

export interface IntifactIntegrationInput {
  enabled: boolean;
  /** Vacío: se conserva la guardada. */
  api_key?: string | null;
  company_ruc: string | null;
  webhook_secret?: string | null;
  auto_issue: boolean;
  /** Ausente: se conserva. */
  issue_trigger?: IssueTrigger;
  email_customer: boolean;
}

export interface Series {
  id: string;
  type: DocType;
  doc_type: string;
  series: string;
  first_number: number;
  is_active: boolean;
  issued: number;
  last_number: number | null;
  next_number: number;
}

export interface PendingOrder {
  order_id: string;
  kind: "service" | "adjustment";
  parent_order_id: string | null;
  created_on: string | null;
  order_status: string;
  payment_method: string | null;
  total: Money;
  pets: string | null;
  user_id: string;
  customer_name: string;
  customer_email: string | null;
  customer_dni: string | null;
  suggested_doc_type: string;
  /** 00000000 = consumidor final. */
  suggested_doc_number: string;
  auto_issuable: boolean;
  failed_attempts: number;
  last_error: string | null;
}

export interface IssueInput {
  type: DocType;
  customer_doc_type?: CustomerDocType | null;
  customer_doc_number?: string | null;
  customer_name?: string | null;
  customer_address?: string | null;
  customer_email?: string | null;
}

export interface DocumentLine {
  description: string;
  quantity: number;
  unit_value: Money;
  unit_price: Money;
  igv: Money;
  total: Money;
}

export interface Preview {
  type: DocType;
  number: string;
  issue_date: string;
  customer_doc_type: string;
  customer_doc_number: string;
  customer_name: string;
  customer_address: string | null;
  customer_email: string | null;
  lines: DocumentLine[];
  taxable_amount: Money;
  igv: Money;
  total: Money;
  amount_in_words: string | null;
  environment: string;
}

export interface InvoiceDocument {
  id: string;
  order_id: string | null;
  order_kind: "service" | "adjustment" | null;
  pets: string | null;
  type: DocType;
  doc_type: string;
  series: string;
  number: string;
  full_number: string;
  issue_date: string;
  customer_doc_type: string;
  customer_doc_number: string;
  customer_name: string;
  customer_address: string | null;
  customer_email: string | null;
  taxable_amount: Money;
  igv: Money;
  total: Money;
  currency: string;
  status: string;
  response_code: string | null;
  response_description: string | null;
  environment: "test" | "live";
  automatic: boolean;
  customer_notified_at: string | null;
  days_left_to_void: number;
  created_at: string;
}

export interface InvoiceDocumentDetail extends InvoiceDocument {
  lines: DocumentLine[];
  amount_in_words: string | null;
  hash: string | null;
  void_reason: string | null;
  voided_on: string | null;
}

export interface DirectoryRow {
  origin: "USER" | "COMPANY";
  id: string;
  name: string;
  trade_name: string | null;
  doc_type: string;
  doc_number: string;
  address: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  history: { boletas: number; facturas: number; total: Money; last: string | null };
}

export interface CustomerSuggestion {
  origin: "USER" | "COMPANY";
  id: string;
  doc_type: CustomerDocType;
  doc_number: string;
  name: string;
  address: string | null;
  email: string | null;
  detail: string;
}

export interface CompanyInput {
  ruc?: string;
  legal_name?: string;
  trade_name?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
}

export interface AccountingMonth {
  month: string;
  boletas: number;
  facturas: number;
  voided: number;
  total: Money;
}

export type AccountingReport =
  | "resumen-totales" | "resumen-facturas" | "compendio-boletas" | "compendio-facturas" | "registro-ventas";

// ---------- Estados SUNAT ----------

export const DOCUMENT_STATUS: Record<string, { label: string; cls: string }> = {
  ACEPTADO: { label: "Aceptado", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  ENCOLADO: { label: "En cola", cls: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  ENVIANDO: { label: "Enviando", cls: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  ANULANDO: { label: "Anulando", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  ANULADO: { label: "Anulado", cls: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  RECHAZADO: { label: "Rechazado", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  ERROR: { label: "Error", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  COLA_FALLIDA: { label: "Falló el envío", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};

export const documentStatus = (s: string) =>
  DOCUMENT_STATUS[s] ?? { label: s, cls: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" };

// ---------- HTTP ----------

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  if (!res.ok) throw new Error(await parseApiError(res));
  return res.json() as Promise<T>;
}

const send = <T>(path: string, method: string, body?: unknown) =>
  getJson<T>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

// ---------- Integración ----------

export const getIntifactIntegration = () => getJson<IntifactIntegration>("/admin/integrations/intifact");

/** Todo o nada: 422 INVOICING_INVALID (con `field`) o 503 ENCRYPTION_UNAVAILABLE no guardan nada. */
export const updateIntifactIntegration = (input: IntifactIntegrationInput) =>
  send<IntifactIntegration>("/admin/integrations/intifact", "PUT", input);

/** Lista las empresas de la cuenta y verifica el RUC emisor: no emite nada. */
export const testIntifactConnection = () =>
  send<{ ok: boolean; message: string }>("/admin/integrations/intifact/test", "POST");

// ---------- Series ----------

export const listSeries = () => getJson<Series[]>("/admin/invoicing/series");
export const createSeries = (input: { type: DocType; series: string; first_number: number; is_active: boolean }) =>
  send<Series>("/admin/invoicing/series", "POST", input);
export const updateSeries = (id: string, input: { series?: string; first_number?: number; is_active?: boolean }) =>
  send<Series>(`/admin/invoicing/series/${id}`, "PATCH", input);

// ---------- Pendientes y emisión ----------

/** Órdenes listas para emitir según `issue_trigger` (con "service", solo los servicios realizados). */
export const listPending = (p: { date_from?: string; date_to?: string; q?: string; page?: number; page_size?: number }) =>
  getJson<{ items: PendingOrder[]; total: number; total_amount: Money; issue_trigger: IssueTrigger }>(
    `/admin/invoicing/pending${query(p)}`,
  );

/** No envía nada a SUNAT: número que tendría, líneas, IGV y total calculados por Intifact. */
export const previewDocument = (orderId: string, input: IssueInput) =>
  send<Preview>(`/admin/invoicing/orders/${orderId}/preview`, "POST", input);

export const issueDocument = (orderId: string, input: IssueInput) =>
  send<InvoiceDocumentDetail>(`/admin/invoicing/orders/${orderId}/issue`, "POST", input);

export const MAX_BATCH_ISSUE = 50;

export interface IssueBatchItem {
  order_id: string;
  /** Se envió a Intifact: el estado SUNAT está en `document.status` (puede ser RECHAZADO). */
  ok: boolean;
  document: InvoiceDocument | null;
  /** Por qué no se emitió: NEEDS_CUSTOMER_DATA, ORDER_NOT_READY, DOCUMENT_EXISTS, NOT_FOUND, INTIFACT_ERROR… */
  code: string | null;
  message: string | null;
}

/** Boletas de varias órdenes listas (hasta 50) con los datos del perfil. Un error no detiene las demás. */
export const issueBatch = (orderIds: string[]) =>
  send<{ items: IssueBatchItem[]; issued: number; failed: number }>("/admin/invoicing/issue-batch", "POST", {
    order_ids: orderIds,
  });

export const orderDocuments = (orderId: string) =>
  getJson<InvoiceDocument[]>(`/admin/invoicing/orders/${orderId}/documents`);

// ---------- Registro ----------

export interface RegistryFilters {
  type?: DocType | "";
  status?: string;
  date_from?: string;
  date_to?: string;
  q?: string;
  environment?: "test" | "live" | "";
  page?: number;
  page_size?: number;
}

export const listDocuments = (f: RegistryFilters) =>
  getJson<{ items: InvoiceDocument[]; total: number; accepted_amount: Money }>(
    `/admin/invoicing/documents${query({ ...f })}`,
  );

export const getDocument = (id: string) => getJson<InvoiceDocumentDetail>(`/admin/invoicing/documents/${id}`);
export const refreshDocument = (id: string) =>
  send<InvoiceDocumentDetail>(`/admin/invoicing/documents/${id}/refresh`, "POST");
export const voidDocument = (id: string, reason: string) =>
  send<InvoiceDocumentDetail>(`/admin/invoicing/documents/${id}/void`, "POST", { reason });

// ---------- Archivos ----------

function filenameFrom(res: Response, fallback: string): string {
  const cd = res.headers.get("Content-Disposition") ?? "";
  return /filename="?([^";]+)"?/.exec(cd)?.[1] ?? fallback;
}

async function fetchBlob(path: string, fallback: string): Promise<{ blob: Blob; name: string }> {
  const res = await apiFetch(path);
  if (!res.ok) throw new Error(await parseApiError(res));
  return { blob: await res.blob(), name: filenameFrom(res, fallback) };
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** PDF en una pestaña nueva (la descarga lleva el token, por eso no es un enlace directo). */
export async function openDocumentPdf(id: string, format: "a4" | "ticket80" | "ticket58" = "a4") {
  const tab = window.open("", "_blank");
  try {
    const { blob } = await fetchBlob(`/admin/invoicing/documents/${id}/pdf?format=${format}`, "comprobante.pdf");
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    throw e;
  }
}

export async function downloadDocumentFile(id: string, kind: "pdf" | "xml" | "cdr") {
  const { blob, name } = await fetchBlob(`/admin/invoicing/documents/${id}/${kind}`, `comprobante.${kind}`);
  saveBlob(blob, name);
}

export async function downloadAccountingReport(month: string, report: AccountingReport) {
  const { blob, name } = await fetchBlob(`/admin/invoicing/accounting/${month}/${report}`, `${report}-${month}`);
  saveBlob(blob, name);
}

// ---------- Clientes de facturación ----------

export const listCustomers = (p: { q?: string; origin?: "USER" | "COMPANY" | ""; with_documents?: boolean;
  page?: number; page_size?: number }) =>
  getJson<{ items: DirectoryRow[]; total: number }>(`/admin/invoicing/customers${query(p)}`);

export const searchCustomers = (q: string) =>
  getJson<CustomerSuggestion[]>(`/admin/invoicing/customers/search${query({ q })}`);

export const createCompany = (input: CompanyInput) => send<{ id: string }>("/admin/invoicing/companies", "POST", input);
export const updateCompany = (id: string, input: CompanyInput) =>
  send<{ id: string }>(`/admin/invoicing/companies/${id}`, "PATCH", input);

// ---------- Contabilidad ----------

export const listAccountingMonths = () => getJson<AccountingMonth[]>("/admin/invoicing/accounting");
