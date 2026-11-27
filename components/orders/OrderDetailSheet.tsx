"use client";

// Detalle de una orden. Spec: specs/features/0002-detalle-orden.
// Cada bloque se carga por separado: si uno falla, el resto se ve igual.
// Única acción: generar el cobro por diferencia de peso (paku-backend feature 0003-saldo-por-peso).

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  ANSWER_LABELS,
  REVIEW_STATUS_LABELS,
  SERVICE_CODE_LABELS,
  BATH_BEHAVIOR_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  PHOTO_KIND_LABELS,
  SERVICE_STEPS,
  SERVICE_STEP_LABELS,
  SKIP_REASON_LABELS,
  SPECIES_LABELS,
  label,
  orderStatusBadge,
  orderStatusLabel,
  yesNo,
} from "@/lib/labels";
import {
  fmtDateTime,
  fmtTotal,
  type DeliveryAddress,
  type Order,
  type OrderItem,
  type OrderPhoto,
  fmtMoney,
  fmtYmd,
  hasPendingExtraCharge,
  reservedDate,
} from "@/lib/orders";
import { createOrderAdjustment } from "@/lib/services/petRecords";
import {
  getDelayReports,
  getOrder,
  getOrderPhotos,
  getStopDetail,
  listAllOrders,
  listGroomers,
  registerManualPayment,
  type ManualPaymentMethod,
  reviewOrder,
  type GroomerSummary,
} from "@/lib/services/orders";
import { getDistrictName } from "@/lib/services/geo";
import { orderDocuments, soles } from "@/lib/services/invoicing";
import { DocumentDialog } from "@/components/invoicing/DocumentDialog";
import { StatusBadge } from "@/components/invoicing/shared";
import Link from "next/link";

// ── Carga por bloque ─────────────────────────────────────────────────────────

type Block<T> = { loading: boolean; data?: T; error?: string };

// Carga `load` cada vez que cambia `key`. `key` null = no cargar.
function useBlock<T>(key: string | null, load: () => Promise<T>): Block<T> {
  const [state, setState] = useState<{ key: string | null; data?: T; error?: string }>({ key: null });
  useEffect(() => {
    if (!key) return;
    let alive = true;
    load()
      .then((data) => alive && setState({ key, data }))
      .catch((e) => alive && setState({ key, error: e instanceof Error ? e.message : "Error de conexión" }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se recarga solo al cambiar la clave
  }, [key]);
  if (!key) return { loading: false };
  return state.key === key ? { loading: false, data: state.data, error: state.error } : { loading: true };
}

// Los groomers casi no cambian: una sola carga por sesión.
let groomersCache: Promise<GroomerSummary[]> | null = null;
const cachedGroomers = () => (groomersCache ??= listGroomers().catch(() => []));

// ── Piezas de presentación ───────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-md border bg-background p-4">
      <h3 className="mb-3 text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Field({ name, value }: { name: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{name}</p>
      <div className="font-medium text-foreground">{value}</div>
    </div>
  );
}

function BlockState({ block, empty }: { block: Block<unknown>; empty?: string }) {
  if (block.loading) return <p className="text-sm text-muted-foreground">Cargando…</p>;
  if (block.error) return <p className="text-sm text-destructive">{block.error}</p>;
  return empty ? <p className="text-sm text-muted-foreground">{empty}</p> : null;
}

const money = (n: number, currency?: string | null) => `${n} ${currency ?? ""}`.trim();

// Cobro manual (C-63, C-64): tarjeta / Yape = cobrado por Culqi fuera de la app (link de pago o panel; paga comisión)
const MANUAL_METHODS: [ManualPaymentMethod, string][] = [
  ["transfer", "Transferencia"],
  ["cash", "Efectivo"],
  ["card", "Tarjeta (Culqi)"],
  ["yape", "Yape (Culqi)"],
  ["other", "Otro"],
];

// ── Panel ────────────────────────────────────────────────────────────────────

export function OrderDetailSheet({
  orderId,
  onClose,
  onChanged,
}: {
  orderId: string | null;
  onClose: () => void;
  onChanged?: () => void; // tras generar un cobro, para refrescar la lista de quien abrió el detalle
}) {
  // Sube al generar el cobro: recarga la orden y sus ajustes.
  const [version, setVersion] = useState(0);
  const orderKey = orderId ? `${orderId}:${version}` : null;
  const order = useBlock(orderKey, () => getOrder(orderId!));
  const stop = useBlock(orderId, () => getStopDetail(orderId!));
  const photos = useBlock(orderId, () => getOrderPhotos(orderId!));
  const delays = useBlock(orderId, () => getDelayReports(orderId!));
  const adjustments = useBlock(orderKey, async () =>
    (await listAllOrders()).filter((o) => o.parent_order_id === orderId)
  );
  // Comprobantes electrónicos de la orden (C-55)
  const documents = useBlock(orderKey, () => orderDocuments(orderId!));
  const [openDocument, setOpenDocument] = useState<string | null>(null);
  const [charging, setCharging] = useState(false);
  const [chargeError, setChargeError] = useState<string | null>(null);

  // Cobro hecho fuera de la app (C-63)
  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<ManualPaymentMethod>("transfer");
  const [payNote, setPayNote] = useState("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const submitManualPayment = async () => {
    if (!orderId) return;
    setPaying(true);
    setPayError(null);
    try {
      await registerManualPayment(orderId, payMethod, payNote.trim());
      setPayOpen(false);
      setPayNote("");
      setVersion((v) => v + 1);
      onChanged?.();
    } catch (e) {
      setPayError(e instanceof Error ? e.message : "Error de conexión");
    } finally {
      setPaying(false);
    }
  };

  // Revisión previa (C-29): aprobar habilita asignar; rechazar cancela la orden
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const submitReview = async (approved: boolean) => {
    if (!orderId) return;
    if (!approved && !confirm("¿Rechazar? Se cancelará la orden y se liberará el cupo. La devolución del pago se gestiona aparte.")) return;
    setReviewing(true);
    setReviewError(null);
    try {
      await reviewOrder(orderId, approved, reviewNote.trim() || undefined);
      setReviewNote("");
      setVersion((v) => v + 1);
      onChanged?.();
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : "Error de conexión");
    } finally {
      setReviewing(false);
    }
  };

  const generateCharge = async () => {
    if (!orderId || !order.data?.extra_charge) return;
    if (!confirm(`¿Generar el cobro de ${fmtMoney(order.data.extra_charge, order.data.currency)} al cliente?`)) return;
    setCharging(true);
    setChargeError(null);
    try {
      await createOrderAdjustment(orderId);
      setVersion((v) => v + 1);
      onChanged?.();
    } catch (e) {
      setChargeError(e instanceof Error ? e.message : "Error de conexión");
    } finally {
      setCharging(false);
    }
  };
  const groomers = useBlock(orderId ? "groomers" : null, cachedGroomers);

  const o = order.data;
  const address = (o?.delivery_address_snapshot ?? null) as DeliveryAddress | null;
  const district = useBlock(address?.district_id ?? null, () => getDistrictName(address!.district_id!));

  const [copied, setCopied] = useState(false);
  const [bigPhoto, setBigPhoto] = useState<OrderPhoto | null>(null);

  const groomerName = (id?: string | null) => {
    if (!id) return "-";
    const g = groomers.data?.find((x) => x.id === id);
    return g ? [g.first_name, g.last_name].filter(Boolean).join(" ") || id.slice(0, 8) : id.slice(0, 8) + "…";
  };

  const copyId = async () => {
    if (!orderId) return;
    try {
      await navigator.clipboard.writeText(orderId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* el navegador no permitió copiar */
    }
  };

  const items = (Array.isArray(o?.items_snapshot) ? o!.items_snapshot : []) as OrderItem[];
  const baseItems = items.filter((i) => i.kind === "service_base");
  const addonItems = items.filter((i) => i.kind === "service_addon");
  const addonDoneAt = (refId: string) => o?.addons_done?.find((a) => a.addon_id === refId)?.done_at;

  const stepStartedAt = (step: string) => o?.service_steps_log?.find((s) => s.step === step)?.started_at;
  const pet = stop.data?.pet;
  const client = stop.data?.client;

  return (
    <>
      <Sheet open={!!orderId} onOpenChange={(v) => !v && onClose()}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle className="flex flex-wrap items-center gap-2">
              Orden <span className="font-mono">{orderId?.slice(0, 8)}</span>
              {o && (
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${orderStatusBadge(o.status)}`}>
                  {orderStatusLabel(o.status)}
                </span>
              )}
            </SheetTitle>
            <SheetDescription>Detalle de la orden.</SheetDescription>
          </SheetHeader>

          <div className="space-y-4 p-4">
            {/* Resumen */}
            <Section title="Resumen">
              {!o ? (
                <BlockState block={order} />
              ) : (
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <Field name="Total" value={fmtTotal(o)} />
                  <Field
                    name="Pago"
                    value={`${label(PAYMENT_STATUS_LABELS, o.payment_status)}${
                      o.payment_method ? ` · ${label(PAYMENT_METHOD_LABELS, o.payment_method)}` : ""
                    }`}
                  />
                  {o.payment_note && (
                    <div className="col-span-2">
                      <Field
                        name="Cobro registrado a mano"
                        value={
                          <span className="text-sm font-normal">
                            {o.payment_note}
                            <span className="block text-xs text-muted-foreground">{fmtDateTime(o.payment_registered_at)}</span>
                          </span>
                        }
                      />
                    </div>
                  )}
                  {o.status !== "cancelled" && (o.payment_status === "pending" || o.payment_status === "failed") && (
                    <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <span>Pago {o.payment_status === "failed" ? "fallido" : "pendiente"}. ¿Se cobró fuera de la app?</span>
                      <Button size="sm" variant="outline" className="h-7" onClick={() => { setPayError(null); setPayOpen(true); }}>
                        Registrar cobro manual
                      </Button>
                    </div>
                  )}
                  {o.payment_status === "paid" && o.payment_registered_at && (
                    <div className="col-span-2">
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs"
                        onClick={() => {
                          setPayError(null);
                          setPayMethod((o.payment_method as ManualPaymentMethod) ?? "transfer");
                          setPayNote(o.payment_note ?? "");
                          setPayOpen(true);
                        }}>
                        Corregir cobro manual
                      </Button>
                    </div>
                  )}
                  <Field name="Día reservado" value={fmtYmd(reservedDate(o))} />
                  <Field name="Programada" value={fmtDateTime(o.scheduled_at)} />
                  <Field name="Groomer" value={groomerName(o.groomer_id)} />
                  <Field name="Creada" value={fmtDateTime(o.created_at)} />
                  <Field name="Actualizada" value={fmtDateTime(o.updated_at)} />
                  <div className="col-span-2">
                    <Field
                      name="ID"
                      value={
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-xs break-all">{o.id}</span>
                          <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={copyId}>
                            {copied ? "Copiado" : "Copiar"}
                          </Button>
                        </span>
                      }
                    />
                  </div>
                </div>
              )}
            </Section>

            {/* Revisión previa (C-29) */}
            {o?.review_status && (
              <Section title="Revisión previa">
                <div className="space-y-2 text-sm">
                  <span
                    className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${
                      o.review_status === "pending"
                        ? "bg-amber-100 text-amber-900"
                        : o.review_status === "approved"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-red-100 text-red-800"
                    }`}
                  >
                    {label(REVIEW_STATUS_LABELS, o.review_status)}
                  </span>
                  <p className="text-muted-foreground">
                    {o.recommendation?.review_text ??
                      "El cliente indicó el manto muy apelmazado."}{" "}
                    Revisa las fotos del cliente (sección Fotos) antes de decidir.
                  </p>
                  {o.review_note && <p>Nota: {o.review_note}</p>}
                  {o.review_status === "pending" && (
                    <div className="space-y-2">
                      <textarea
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        placeholder="Nota para el cliente (opcional)"
                        value={reviewNote}
                        onChange={(e) => setReviewNote(e.target.value)}
                      />
                      <div className="flex gap-2">
                        <Button size="sm" disabled={reviewing} onClick={() => submitReview(true)}>
                          Aprobar
                        </Button>
                        <Button size="sm" variant="destructive" disabled={reviewing} onClick={() => submitReview(false)}>
                          Rechazar y cancelar
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">Hasta aprobarla no se puede asignar un groomer.</p>
                    </div>
                  )}
                  {reviewError && <p className="text-destructive">{reviewError}</p>}
                </div>
              </Section>
            )}

            {/* Indicaciones del cliente y recomendación (C-29) */}
            {o?.recommendation && (
              <Section title="Indicaciones del cliente">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  {Object.entries(o.recommendation.answers ?? {}).map(([qid, code]) => (
                    <Field
                      key={qid}
                      name={ANSWER_LABELS[qid]?.label ?? qid}
                      value={ANSWER_LABELS[qid]?.options[code] ?? code}
                    />
                  ))}
                  <Field
                    name="Servicio recomendado"
                    value={
                      o.recommendation.recommended_service_code
                        ? `${label(SERVICE_CODE_LABELS, o.recommendation.recommended_service_code)}${
                            o.recommendation.chose_recommended ? " (lo eligió)" : " (eligió otro)"
                          }`
                        : "-"
                    }
                  />
                  <Field
                    name="Fotos antes de pagar"
                    value={o.requires_photos ? "Requeridas" : "No requeridas"}
                  />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Reglas: {[o.recommendation.service_rule_id, ...(o.recommendation.addons ?? []).map((a) => a.rule_id)]
                    .filter(Boolean)
                    .join(", ") || "-"}{" "}
                  · {o.recommendation.version ?? ""}
                </p>
              </Section>
            )}

            {/* Cliente y dirección */}
            <Section title="Cliente y dirección">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <Field
                  name="Cliente"
                  value={
                    client ? [client.first_name, client.last_name].filter(Boolean).join(" ") || "-" : stop.loading ? "Cargando…" : "-"
                  }
                />
                <Field
                  name="Teléfono"
                  value={
                    client?.phone ? (
                      <a href={`tel:${client.phone}`} className="text-primary underline-offset-4 hover:underline">
                        {client.phone}
                      </a>
                    ) : (
                      "-"
                    )
                  }
                />
                <div className="col-span-2">
                  <Field
                    name="Dirección"
                    value={
                      address ? (
                        <span>
                          {[
                            address.address_line,
                            address.building_number,
                            address.apartment_number,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                          {district.data ? ` — ${district.data}` : ""}
                          {address.label ? ` (${address.label})` : ""}
                          {address.lat != null && address.lng != null && (
                            <>
                              {" · "}
                              <a
                                href={`https://www.google.com/maps?q=${address.lat},${address.lng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary underline-offset-4 hover:underline"
                              >
                                Ver en el mapa
                              </a>
                            </>
                          )}
                        </span>
                      ) : o ? (
                        "Sin dirección"
                      ) : (
                        "-"
                      )
                    }
                  />
                </div>
                {address?.reference && (
                  <div className="col-span-2">
                    <Field name="Referencia" value={address.reference} />
                  </div>
                )}
              </div>
              {stop.error && <p className="mt-2 text-xs text-destructive">Cliente: {stop.error}</p>}
            </Section>

            {/* Mascota */}
            <Section title="Mascota">
              {!pet ? (
                <BlockState block={stop} empty="Sin datos de la mascota (puede haber sido eliminada)." />
              ) : (
                <div className="flex items-start gap-3">
                  {pet.photo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- URL firmada de GCS
                    <img src={pet.photo_url} alt={`Foto de ${pet.name}`} className="h-14 w-14 rounded-full border object-cover" />
                  ) : null}
                  <div className="grid flex-1 grid-cols-2 gap-3 text-sm">
                    <Field
                      name="Nombre"
                      value={`${pet.name} · ${label(SPECIES_LABELS, pet.species)}${pet.breed_name ? ` · ${pet.breed_name}` : ""}`}
                    />
                    <Field name="Peso declarado" value={pet.weight_kg != null ? `${pet.weight_kg} kg` : "-"} />
                    <Field name="Piel sensible" value={yesNo(pet.skin_sensitivity)} />
                    <Field name="En el baño" value={label(BATH_BEHAVIOR_LABELS, pet.bath_behavior)} />
                    <Field name="Tolera el secado" value={yesNo(pet.tolerates_drying)} />
                    <Field name="Tolera el corte de uñas" value={yesNo(pet.tolerates_nail_clipping)} />
                    <Field name="Shampoo especial" value={yesNo(pet.special_shampoo)} />
                    {pet.notes && (
                      <div className="col-span-2">
                        <Field name="Notas" value={<span className="whitespace-pre-wrap">{pet.notes}</span>} />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Section>

            {/* Servicio */}
            <Section title="Servicio">
              {!o ? (
                <BlockState block={order} />
              ) : items.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin ítems.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {baseItems.map((i) => (
                    <li key={i.id} className="flex justify-between gap-3">
                      <span className="font-medium">{i.name ?? "Servicio"}</span>
                      <span className="tabular-nums">{money(i.unit_price * i.qty, o.currency)}</span>
                    </li>
                  ))}
                  {addonItems.map((i) => {
                    const doneAt = addonDoneAt(i.ref_id);
                    return (
                      <li key={i.id} className="flex justify-between gap-3">
                        <span>
                          + {i.name ?? "Complemento"}{" "}
                          <span className={doneAt ? "text-green-700" : "text-muted-foreground"}>
                            {doneAt ? `· realizado ${fmtDateTime(doneAt)}` : "· pendiente"}
                          </span>
                        </span>
                        <span className="tabular-nums">{money(i.unit_price * i.qty, o.currency)}</span>
                      </li>
                    );
                  })}
                  {(o.discount_amount ?? 0) > 0 && (
                    <li className="flex justify-between gap-3 text-emerald-700">
                      <span>Descuento de campaña</span>
                      <span className="tabular-nums">−{money(o.discount_amount!, o.currency)}</span>
                    </li>
                  )}
                  <li className="flex justify-between gap-3 border-t pt-1 font-semibold">
                    <span>Total</span>
                    <span className="tabular-nums">{fmtTotal(o)}</span>
                  </li>
                </ul>
              )}
            </Section>

            {/* Progreso */}
            <Section title="Progreso del servicio">
              {!o ? (
                <BlockState block={order} />
              ) : (o.service_steps_log?.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {o.status === "done" ? "Cerrada sin pasos registrados." : "Todavía no empezó."}
                </p>
              ) : (
                <ol className="space-y-1 text-sm">
                  {SERVICE_STEPS.map((step) => {
                    const at = stepStartedAt(step);
                    const current = o.status === "in_service" && o.service_step === step;
                    return (
                      <li key={step} className="flex justify-between gap-3">
                        <span className={current ? "font-semibold text-primary" : at ? "" : "text-muted-foreground"}>
                          {at ? "✓" : "○"} {SERVICE_STEP_LABELS[step]}
                          {current ? " (actual)" : ""}
                        </span>
                        <span className="tabular-nums text-muted-foreground">{at ? fmtDateTime(at) : "-"}</span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Section>

            {/* Fotos */}
            <Section title="Fotos">
              {!photos.data || photos.data.length === 0 ? (
                <BlockState block={photos} empty="Sin fotos." />
              ) : (
                <div className="space-y-3">
                  {Object.keys(PHOTO_KIND_LABELS).map((kind) => {
                    const list = photos.data!.filter((p) => p.kind === kind);
                    if (list.length === 0) return null;
                    return (
                      <div key={kind}>
                        <p className="mb-1 text-xs font-medium text-muted-foreground">{PHOTO_KIND_LABELS[kind]}</p>
                        <div className="flex flex-wrap gap-2">
                          {list.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setBigPhoto(p)}
                              className="overflow-hidden rounded-md border"
                              title={p.note ?? fmtDateTime(p.created_at)}
                            >
                              {p.read_url ? (
                                // eslint-disable-next-line @next/next/no-img-element -- URL firmada de GCS
                                <img src={p.read_url} alt={`Foto ${PHOTO_KIND_LABELS[kind]}`} className="h-20 w-20 object-cover" />
                              ) : (
                                <span className="flex h-20 w-20 items-center justify-center text-xs text-muted-foreground">
                                  Sin imagen
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Section>

            {/* Demoras */}
            <Section title="Avisos de demora">
              {!delays.data || delays.data.length === 0 ? (
                <BlockState block={delays} empty="Sin avisos de demora." />
              ) : (
                <ul className="space-y-1 text-sm">
                  {delays.data.map((d) => (
                    <li key={d.id}>
                      <span className="font-medium">~{d.delay_minutes} min</span>{" "}
                      <span className="text-muted-foreground">· {fmtDateTime(d.created_at)}</span>
                      {d.note ? <span> — {d.note}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {/* Salto */}
            {o?.skip_reason && (
              <Section title={o.status === "skipped" ? "Parada saltada" : "Se saltó antes de reprogramarse"}>
                <p className="text-sm">
                  <span className="font-medium">{label(SKIP_REASON_LABELS, o.skip_reason)}</span>
                  <span className="text-muted-foreground"> · {fmtDateTime(o.skipped_at)}</span>
                </p>
                {o.skip_note && <p className="mt-1 text-sm italic">“{o.skip_note}”</p>}
              </Section>
            )}

            {/* Peso y cargo extra por peso */}
            {o &&
              (o.parent_order_id ||
                o.measured_weight_kg != null ||
                (o.extra_charge ?? 0) > 0 ||
                (adjustments.data?.length ?? 0) > 0) && (
              <Section title="Peso y cargo extra">
                {o.parent_order_id ? (
                  <p className="text-sm">
                    Esta orden es un cargo extra de la orden{" "}
                    <span className="font-mono">{o.parent_order_id.slice(0, 8)}</span>.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <Field
                      name="Peso declarado"
                      value={o.declared_weight_kg != null ? `${o.declared_weight_kg} kg` : "-"}
                    />
                    <Field
                      name="Peso registrado"
                      value={
                        o.measured_weight_kg != null
                          ? `${o.measured_weight_kg} kg · ${fmtDateTime(o.measured_weight_at)}`
                          : "Sin registrar"
                      }
                    />
                    <Field
                      name="Monto extra"
                      value={(o.extra_charge ?? 0) > 0 ? fmtMoney(o.extra_charge!, o.currency) : "Sin diferencia"}
                    />
                  </div>
                )}

                {adjustments.data?.map((a: Order) => (
                  <p key={a.id} className="mt-3 text-sm">
                    Cobro <span className="font-mono">{a.id.slice(0, 8)}</span> · {fmtTotal(a)} ·{" "}
                    <span className={a.payment_status === "paid" ? "text-green-700" : "text-orange-700"}>
                      {a.status === "cancelled" ? "Cancelado" : label(PAYMENT_STATUS_LABELS, a.payment_status)}
                    </span>
                  </p>
                ))}

                {hasPendingExtraCharge(o) && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Button size="sm" onClick={generateCharge} disabled={charging}>
                      {charging ? "Generando…" : "Generar cobro"}
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      El cliente verá el saldo y no podrá pedir otro servicio hasta pagarlo.
                    </span>
                  </div>
                )}
                {chargeError && <p className="mt-2 text-sm text-destructive">{chargeError}</p>}
              </Section>
            )}

            {/* Comprobante electrónico (C-55) */}
            {o && o.payment_status === "paid" && (
              <Section title="Comprobante electrónico">
                {documents.data && documents.data.length > 0 ? (
                  <div className="space-y-2">
                    {documents.data.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setOpenDocument(d.id)}
                        className="flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm hover:bg-muted"
                      >
                        <span>
                          <span className="font-mono font-semibold">{d.full_number}</span>{" "}
                          <span className="text-muted-foreground">· {d.customer_name} · {soles(d.total)}</span>
                        </span>
                        <StatusBadge status={d.status} />
                      </button>
                    ))}
                  </div>
                ) : (
                  <BlockState block={documents} empty="Todavía no tiene comprobante." />
                )}
                {!documents.loading &&
                  !documents.data?.some((d) => !["RECHAZADO", "ANULADO", "ERROR", "COLA_FALLIDA"].includes(d.status)) && (
                  <Button asChild size="sm" variant="outline" className="mt-3">
                    <Link href="/dashboard/facturacion">Emitir desde Facturación electrónica</Link>
                  </Button>
                )}
              </Section>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <DocumentDialog id={openDocument} onClose={() => setOpenDocument(null)} onChanged={() => setVersion((v) => v + 1)} />

      {/* Cobro hecho fuera de la app (C-63) */}
      <Dialog open={payOpen} onOpenChange={(v) => !v && !paying && setPayOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar cobro manual</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              La orden quedará pagada por {order.data ? fmtTotal(order.data) : "su total"}. Usa esto solo si el cliente pagó
              fuera de la app; queda registrado quién y cuándo.
            </p>
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Cómo se cobró</p>
              <div className="flex flex-wrap gap-2">
                {MANUAL_METHODS.map(([m, text]) => (
                  <Button key={m} size="sm" variant={payMethod === m ? "default" : "outline"} onClick={() => setPayMethod(m)}>
                    {text}
                  </Button>
                ))}
              </div>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Nota (obligatoria)</span>
              <textarea
                className="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm"
                placeholder="N.º de operación, banco, quién recibió el efectivo…"
                maxLength={500}
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
              />
            </label>
            {(payMethod === "card" || payMethod === "yape") && (
              <p className="text-xs text-muted-foreground">
                Cobrado por Culqi (link de pago o panel): el P&amp;L le descuenta la comisión de Culqi.
              </p>
            )}
            {payError && <p className="text-sm text-destructive">{payError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setPayOpen(false)} disabled={paying}>Cancelar</Button>
              <Button onClick={submitManualPayment} disabled={paying || payNote.trim().length < 3}>
                {paying ? "Registrando…" : "Registrar cobro"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!bigPhoto} onOpenChange={(v) => !v && setBigPhoto(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              Foto {bigPhoto ? label(PHOTO_KIND_LABELS, bigPhoto.kind).toLowerCase() : ""} ·{" "}
              {bigPhoto ? fmtDateTime(bigPhoto.created_at) : ""}
            </DialogTitle>
          </DialogHeader>
          {bigPhoto?.read_url && (
            // eslint-disable-next-line @next/next/no-img-element -- URL firmada de GCS
            <img src={bigPhoto.read_url} alt="Foto de la orden" className="max-h-[70vh] w-full rounded-md object-contain" />
          )}
          {bigPhoto?.note && <p className="text-sm">{bigPhoto.note}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
