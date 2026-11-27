"use client";

// Finanzas. Cierre mensual / P&L usa la API (paku-backend C-56); Pagos y conciliación y Variable del groomer siguen
// siendo maquetas (lib/mock/finanzas.ts). El aviso de demo sale solo en las vistas marcadas `demo` en el menú.

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DemoBanner } from "@/components/demo/DemoBanner";
import { findNavItem } from "../nav-config";

export default function FinanzasLayout({ children }: { children: ReactNode }) {
  const demo = findNavItem(usePathname())?.item.demo;
  return (
    <div className="space-y-4">
      {demo && <DemoBanner what="esta información financiera" />}
      {children}
    </div>
  );
}
