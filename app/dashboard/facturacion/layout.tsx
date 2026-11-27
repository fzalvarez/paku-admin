"use client";

// Facturación electrónica con Intifact (paku-backend C-55): por emitir, comprobantes, clientes, series y reportes
// contables. Avisa si la integración no está lista (Configuración → Integraciones).

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { cn } from "@/lib/utils";
import { getIntifactIntegration, type IntifactIntegration } from "@/lib/services/invoicing";

const TABS = [
  { href: "/dashboard/facturacion", label: "Por emitir" },
  { href: "/dashboard/facturacion/comprobantes", label: "Comprobantes" },
  { href: "/dashboard/facturacion/clientes", label: "Clientes" },
  { href: "/dashboard/facturacion/series", label: "Series" },
  { href: "/dashboard/facturacion/reportes", label: "Reportes contables" },
];

export default function FacturacionLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [integration, setIntegration] = useState<IntifactIntegration | null>(null);

  useEffect(() => {
    getIntifactIntegration().then(setIntegration).catch(() => setIntegration(null));
  }, []);

  const r = integration?.readiness;
  const problems: string[] = [];
  if (integration && integration.status === "not_configured") problems.push("Intifact no está configurado");
  else if (integration && !integration.enabled) problems.push("la integración con Intifact está desactivada");
  else if (integration?.status === "error") problems.push("la última prueba de conexión con Intifact falló");
  if (r && !r.boleta_series) problems.push("falta la serie de boletas");
  if (r && !r.factura_series) problems.push("falta la serie de facturas");

  return (
    <div className="space-y-4">
      <PageHeader
        title="Facturación electrónica"
        description="Boletas y facturas ante SUNAT de las órdenes pagadas, emitidas con Intifact."
        className="mb-0"
      />

      {integration?.environment === "test" && integration.configured && (
        <p className="rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200">
          Modo prueba: los comprobantes se envían a SUNAT beta y no tienen valor fiscal.
        </p>
      )}
      {problems.length > 0 && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          No se puede emitir: {problems.join("; ")}.{" "}
          {problems.some((p) => p.includes("Intifact")) ? (
            <Link className="font-medium underline" href="/dashboard/configuracion/integraciones">Ir a Integraciones</Link>
          ) : (
            <Link className="font-medium underline" href="/dashboard/facturacion/series">Ir a Series</Link>
          )}
        </p>
      )}

      <nav className="flex flex-wrap gap-1 border-b">
        {TABS.map((t) => {
          const active = t.href === "/dashboard/facturacion" ? pathname === t.href : pathname.startsWith(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      {children}
    </div>
  );
}
