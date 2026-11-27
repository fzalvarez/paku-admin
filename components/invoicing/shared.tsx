"use client";

// Piezas compartidas de la sección Facturación electrónica (C-55).

import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { documentStatus } from "@/lib/services/invoicing";

export const selectCls = "h-9 rounded-md border bg-background px-2 text-sm";

export function fmtDay(ymd?: string | null) {
  if (!ymd) return "—";
  const [y, m, d] = ymd.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function errorText(e: unknown, fallback: string) {
  return e instanceof Error ? e.message : fallback;
}

export function StatusBadge({ status }: { status: string }) {
  const s = documentStatus(status);
  return <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", s.cls)}>{s.label}</span>;
}

export function EnvBadge({ environment }: { environment: string | null | undefined }) {
  if (environment !== "test") return null;
  return (
    <span className="whitespace-nowrap rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-sky-800 dark:bg-sky-950 dark:text-sky-300">
      Prueba
    </span>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: "warn" | "danger" }) {
  return (
    <Card className={cn(tone === "danger" ? "border-red-300 dark:border-red-800" : tone === "warn" && "border-amber-300 dark:border-amber-800")}>
      <CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={cn("text-xl font-semibold tabular-nums", tone === "danger" ? "text-red-600" : tone === "warn" && "text-amber-700 dark:text-amber-400")}>
          {value}
        </p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 pt-3 text-sm">
      <button className="rounded-md border px-2 py-1 disabled:opacity-40" disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</button>
      <span className="text-muted-foreground">Página {page} de {pages}</span>
      <button className="rounded-md border px-2 py-1 disabled:opacity-40" disabled={page >= pages} onClick={() => onPage(page + 1)}>Siguiente</button>
    </div>
  );
}
