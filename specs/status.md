# Estado — Paku Admin

> Actualizado: 2026-10-05

## Entorno

- La copia vigente en el equipo de desarrollo es `Odyssoft/paku-admin` (comprobado el 2026-12-29: `Odyssoft/Paku/paku-admin` quedó 35 commits atrás).
- Despliegue: Vercel. Backend: GCP. Se despliega seguido; un despliegue se puede repetir sin problema.
- Backend de desarrollo: `https://api.paku.com.pe/paku/api/v1` (`.env`). **Tiene desplegados C-01 a
  C-18** de `paku-backend/docs/cambios-api-para-front.md` (commit `0637388`, verificado en su OpenAPI
  el 2026-10-05).
- Cómo verificar qué versión corre: las descripciones de `/openapi.json` salen del código en ejecución
  (p. ej. `/admin/orders/{id}/assign` dice "Notifica al cliente y al groomer…" desde C-17). Que el
  servidor tenga el commit no basta: hay que reconstruir/reiniciar el contenedor.
- Sin tests. Verificación: `pnpm build`, `pnpm lint` (0 problemas) y Playwright contra el backend de
  desarrollo.

## Qué hay (2026-10-05)

- Login (email/contraseña y Google), solo rol `admin`; rutas protegidas por `proxy.ts`.
- **Operaciones:** Fechas (cupos y reservas por día), Órdenes (filtros en la URL, detalle, cambio de
  estado, cierre a mano, cancelar, registrar peso), Asignación (pendientes y saltadas: asignar,
  reprogramar, cancelar), Ruta del día, Historial clínico.
- **Catálogo:** Tienda, Razas, Mascotas (solo lectura).
- **Cuentas:** Groomers, Usuarios (cambio de rol).
- Campana de avisos (paradas saltadas y demoras).

## Compatibilidad con la API nueva — fase 1 (2026-10-04, commit `c3c8a35`)

| Qué estaba roto | Corrección |
|---|---|
| Lista de groomers vacía → no se podía asignar (`?role=ally`, C-09) | `?role=groomer` en Groomers y Asignación |
| Asignar orden → 422 (body con `ally_id`, C-09) | body con `groomer_id` |
| Columna y filtro de groomer en órdenes (`ally_id`, C-09) | `groomer_id` |
| Crear groomer y cambiar rol (`role: "ally"`, C-09) | `role: "groomer"`; tipos en `lib/labels.ts` |
| La página de órdenes se caía con una orden saltada (C-13) | `skipped` reconocido; se puede cancelar |
| Ficha de mascota → 401 (`GET /pets/{id}` sin token, C-04) | Mascotas rehecha en solo lectura (ver Observaciones) |
| Historial de peso → 404 (`/weight-history` no existe) | registros `weight_record` de `/pets/{id}/records` |
| Errores con código se veían como `[object Object]` | `lib/apiHelpers.ts`: un solo parser, mensajes en español |
| El modal de cambio de estado ofrecía "cancelled" (el backend lo rechaza con 409) | cancelar solo con su botón |
| El mensaje "Orden asignada" nunca se mostraba | corregido |
| `/` mostraba la plantilla de create-next-app | redirige a `/dashboard` |
| Una orden sin groomer se podía pasar a "En camino" | bloqueado: primero se asigna |
| El buscador de clientes mostraba "Sin resultados" después de elegir uno | corregido (`OwnerSearch`) |

Verificado (2026-10-04) con sesión de admin contra el backend de desarrollo:
- `pnpm build` pasa; parámetros contrastados con su OpenAPI.
- Lecturas: groomers, usuarios, órdenes (con filtros de estado y groomer), mascotas, ficha y peso.
- Escrituras probadas sin modificar datos (IDs inexistentes / transiciones rechazadas): `/assign` con
  `groomer_id` es aceptado (el viejo `ally_id` da 422); cambio de rol a `groomer` aceptado (`ally` da
  422); `/status` hacia `cancelled` da 409, por eso se quitó del modal.
- Recorrido en navegador (Playwright) de todas las páginas, modales y la ficha de mascota: sin errores
  de consola ni respuestas de la API con error. Rutas viejas redirigen (308).
- Escritura real sobre la orden de prueba `df17f50c`: asignada a "Ally Prueba" para el 06/10 10:00
  (`/assign` → 201, mensaje de éxito visible) y pasada a "En camino" (`/status` → 200).
- `606a1b16`: asignada y llevada En camino → En servicio → Terminada con **cierre a mano** (aviso y
  botón "Cerrar a mano" visibles; `/status` → 200 en cada paso).
- `3b144c8f`: asignada a "Ally Prueba" (06/10 10:00), queda en Creada/Asignada.
- **2026-10-05: se borraron las cuentas de prueba** (admin `groomer.paku@…` y groomer "Ally Prueba").
  Las órdenes `df17f50c` y `3b144c8f` quedaron asignadas a ese groomer; para seguir probando hay que
  crear cuentas nuevas y reasignarlas (o usar otras órdenes).
- **No probado con escritura real:** cambiar rol, crear groomer.

## Ajustes por el backend de reservas — C-15 (2026-10-04, commit `b148dcb`)

Según `paku-backend/docs/guia-front-cambios-octubre-2026.md` (commit `7e78250`, desplegado; verificado
2026-10-05):

- Fechas: botón **Reservas** por día → quién reservó (cliente, mascota, estado, vencimiento) con
  `GET /admin/availability/{slot_id}/holds`. Probado 2026-10-05: responde 200 ("Nadie reservó este
  día": ningún cupo tiene reservas todavía).
- Editar capacidad: ya no se puede bajar por debajo de lo reservado (el backend responde 409
  `CAPACITY_BELOW_BOOKED`); se valida antes de enviar y se corrigió el texto que decía lo contrario.
- `SLOT_EXISTS` y `SERVICE_NOT_FOUND` llegan con mensaje en español; el parser los muestra tal cual.
- Cancelar una orden: la confirmación avisa que se libera el cupo y, si estaba pagada, que no hay
  devolución automática.
- "slot" → "día"/"cupos" en la interfaz de Fechas.

## Backend C-16 a C-18 (revisado 2026-10-05)

- **C-16** (`4e06acd`): se eliminó `PATCH /orders/{id}` (el admin nunca lo usó) y la demora se puede
  avisar también en `created`. Sin cambios en el admin: la campana ya lleva al detalle de la orden.
- **C-17** (`0637388`): el backend avisa al groomer al asignar, reprogramar, reasignar (también al
  anterior) o cancelar. El admin lo dice en el formulario de asignar/reprogramar ("Al guardar se avisa
  al cliente y al groomer", y al groomer anterior si cambia) y en las confirmaciones de cancelar.
- **C-18** (`0637388`): arreglo de push y `PUSH_PROVIDER`. No afecta al admin (no usa push).

## Día reservado al asignar — 0006 (2026-10-05)

- El cliente elige el **día** (reserva, C-15) y el admin la **hora** al asignar (orden de la ruta). El
  día está en `items_snapshot[service_base].meta.scheduled_date`; `meta.scheduled_time` es un relleno
  que exige el carrito y no se muestra.
- Asignación: columna "Día reservado"; el modal muestra "Día elegido por el cliente", precarga el día
  (no en reprogramación ni si ya pasó) y pide día y hora por separado; avisa si se elige otro día
  (el cupo sigue en el reservado). Detalle de la orden: "Día reservado".
- Pedido al backend **C-21** (enviado): validar en `/assign` que el día sea el reservado (salvo
  reprogramar), `reserved_date` en `OrderOut` (el admin ya lo usa si viene) y `meta.scheduled_time`
  opcional. Pedido **C-20** (enviado): avisar a los admins cuando una orden queda pagada.

## Saldo por diferencia de peso — C-24 (2026-10-12)

Feature `paku-backend/specs/features/0003-saldo-por-peso`. El groomer solo registra el peso; **el admin
revisa y genera el cobro** (único rol que puede, una vez por orden, por el `extra_charge` guardado).
- Órdenes: badge "Diferencia de peso · monto" cuando hay `extra_charge` sin `adjustment_order_id`;
  acción "Cobrar diferencia de peso" abre el detalle. "Registrar peso" solo en aceptada, en camino o en
  servicio (donde el backend lo guarda en la orden).
- Detalle: sección "Peso y cargo extra" (declarado, registrado, monto), botón "Generar cobro" y estado de
  pago o cancelación del cobro. La mascota muestra "Peso declarado" (el de la compra).
- `PriceCheckDialog` ya no manda `pet_id` y solo se abre si la diferencia es > 0 (si baja no se devuelve).
- Perdonar un saldo: cancelar la orden de ajuste ("Cargo extra") desde Órdenes.

## Precios por tipo de pelaje — 0007 / C-25 (2026-10-12)

- El backend cotiza por el tipo de pelaje de la raza; razas fuera del catálogo y pelajes sin precio usan
  la fila «Mestizo u otra raza».
- Nueva página Tienda → categoría → **Precios**: tabla pelaje × peso por producto y adicional (copiar
  con %, ajustar %, alertas, reglas antiguas aparte), comparar productos (cruces en rojo) y simulador.
- Se eliminó el panel de reglas sueltas (un solo flujo).

## Inventario (demo): editar y crear recetas (2026-10-28)

Maqueta sin backend; vive en memoria (`DemoInventoryProvider`, se pierde al recargar).
- Recetas y costeo: botón **Editar** por receta y **Nueva receta**. Modal con insumos (agregar, quitar,
  cantidad con su unidad), costo por línea y total en vivo, y diferencia contra la versión actual.
- Editar no cambia la llave de Pricing V2 (servicio + peso + pelaje + adicional): otra llave es otra receta.
  Guardar sube la versión (R1 → R2). No se permite crear una receta con una llave que ya existe.
- El costeo de la orden de ejemplo usa las recetas editadas. Los consumos de Movimientos no se recalculan
  (ya registrados con la versión anterior).
- Verificado: `pnpm build` y lint de los archivos tocados. Falta probar en navegador.

## Filtro de fechas desde/hasta (2026-10-28)

Sin cambios en el backend: las vistas demo no lo usan y las reales reciben la lista completa (sin paginar),
así que se filtra en el front, como ya hacía Órdenes. Componente común
`components/dashboard/DateRangeFilter.tsx` (`useDateRange` + inputs), con `?desde=&hasta=` en la URL.

| Vista | Qué fecha filtra |
|---|---|
| Inventario · Insumos | Solo las tarjetas de consumo (sin fechas: octubre). El stock es al día de hoy |
| Inventario · Movimientos | Fecha del movimiento |
| Finanzas · Cierre (real, C-56, C-58) | Hoy, este mes, mes anterior, un mes (`YYYY-MM`) o un rango de fechas; la venta y sus costos van al día del servicio realizado. En un rango, el costo del groomer se prorratea por días |
| Finanzas · Pagos | Fecha de la orden (tarjetas y tabla) |
| Finanzas · Variable groomer | Órdenes del período |
| CRM · Campañas | Campañas vigentes en algún día del período |
| CRM · Recordatorios | Fecha objetivo del aviso |
| CRM · Clientes / Fidelización (inactivos y en riesgo) | Última visita |
| Asignación (real) | Pendientes por día reservado (o creación si no tiene); las saltadas siempre se ven |
| Usuarios (real) | Fecha de registro (`created_at`) |

- Cierre por meses: gastos y depreciación son mensuales; un rango por días obligaría a prorratear (regla no aprobada).
- Verificado: `pnpm build`, `tsc` y `pnpm lint` (0 problemas). Falta probar en navegador.
- Cuando el volumen crezca: pedir al backend filtro por fecha en `GET /admin/orders` (ya en "Pedidos al backend").

## Backend para las maquetas (2026-10-29, sin desplegar)

Detalle en `paku-backend/docs/cambios-api-para-front.md`. Nada de esto está desplegado (faltan las migraciones).

| Vista | API | Estado en el admin |
|---|---|---|
| Inventario · Insumos / Movimientos / Recetas y costeo | C-34 `/admin/inventory/*` | **Conectado** (sin "Demo"). Recetas = tabla pelaje × peso como Precios, por capas (minutos, un insumo por capa), con costo, precio y margen por celda. Movimientos con ajuste de entrada y salida. Costeo de una orden terminada con insumos y mano de obra estimada y real |
| Groomers · costo | C-37 `/admin/groomer-costs` | **Conectado**: columna "Costo / h servicio" y panel con explicación, registro e historial |
| Configuración · Parámetros generales | C-35 `/admin/settings` | **Conectado** (sin "Demo"): formulario desde `sections`, guarda solo lo cambiado |
| Configuración · Parámetros › Integraciones | C-70 `/admin/settings` (`boolean`), `/admin/settings/integrations`, `/admin/settings/changes` | **Conectado** (2026-11-28, sin verificar en navegador): interruptores de HCVet y DNI obligatorio, «Probar conexión» sin credenciales y últimos cambios auditados. 2026-11-29: cola de sincronización con HCVet (`/admin/hcvet/operaciones`) con filtro por estado y «Reintentar» (sin verificar en navegador) |
| CRM · Clientes (y su ficha) | C-36 `/admin/customers*` | **Conectado** (sin "Demo"): filtros en el backend, tarjetas y reglas de segmento desde `/stats` |
| CRM · Campañas | C-38 `/admin/campaigns*` | **Conectado** (sin "Demo" en el menú). Queda demo solo el envío de avisos (canales y vista del push), marcado en la página |
| Órdenes · detalle | C-38 `discount_amount` | Muestra "Descuento de campaña" sobre el total |
| Resumen gerencial (nueva, `/dashboard/resumen`) | C-39 `/admin/dashboard` | **Real** (2026-10-29): mes al día vs. mismo corte del mes anterior, ingreso destacado, cifras con calidad real/estimado/sin datos y regla en el ícono, próximos 7 días con ocupación. Sin desplegar el backend C-39, la página muestra el error de la API |
| Inventario · Capturas (nueva) | C-40 `/admin/inventory/snapshots*` | **Real** (2026-11-01): lista por rango de corte, detalle con filtros, exportar CSV y "Tomar captura ahora". También Exportar CSV en Insumos y Movimientos, y la frecuencia como lista en Parámetros. Necesita la migración `3a4b5c6d7e8f` |
| Inventario · Recetas y costeo · Simulador de servicio (nueva pestaña) | C-46 `POST /admin/inventory/simulate` | **Real** (2026-11-02): servicio, adicionales, raza (o sin raza = mestizo), peso y groomer (o referencia) → precio, insumos, mano de obra, costo total y margen; consumo por insumo con % del costo, stock de hoy y para cuántos servicios alcanza; detalle por servicio y adicional (receta, fila y tramo usados) y avisos (sin receta, sin precio, peso sobre el máximo). Recalcula al cambiar cualquier dato. No registra nada |
| Reporte de ventas (nueva, `/dashboard/ventas`) | C-41 `/admin/reports/sales` | **Real** (2026-11-01): filtros (fechas por compra o servicio, pago, medio, estado, servicio, groomer, distrito, campaña, texto), totales, resúmenes por servicio y medio de pago, exportar CSV y detalle de la orden al hacer clic |
| Campañas · Resultados (`/dashboard/crm/campanas`) | C-42 `/admin/campaigns/results` | **Real** (2026-11-01): por campaña, vendidas y realizadas, clientes y nuevos, descuento, cobrado, costo estimado y margen; total de todas; exportar CSV; «Ver ventas» abre el Reporte de ventas filtrado por la campaña |
| CRM · Fidelización (`/dashboard/crm/fidelizacion`) | C-36 `/admin/customers` + C-43 `by_month` en `/stats` | **Real** (2026-11-02, sin "Demo"): recompra, frecuencia promedio, en riesgo + inactivos y su gasto acumulado, tarjetas por segmento (regla del backend), frecuencia de compra, atendidos por mes (nuevos y que vuelven) y tabla de inactivos y en riesgo. «Venta mensual en riesgo» de la maqueta se cambió por el gasto acumulado (la fórmula no estaba definida) |
| Configuración · Integraciones · Correo saliente | C-44 `/admin/integrations/email*` | **Real** (2026-11-02, sin "Demo" en el menú): proveedor (Resend), API key enmascarada (vacía = se conserva), remitente, responder a, activo, estado y «Enviar prueba» con la última prueba. El resto de la página es informativo. Necesita la migración `4b5c6d7e8f9a` y `CREDENTIALS_ENCRYPTION_KEY` en el servidor (si falta, la tarjeta lo avisa). En Integraciones CRM el correo enlaza aquí |
| Configuración · Integraciones · Envíos de correo | C-45 `/admin/notification-logs*` | **Real** (2026-11-02): registro de envíos con pestañas por estado (con conteos), búsqueda por destinatario o asunto, fechas, paginación, error y próximo reintento, y «Reintentar» en los fallidos. Se recarga al enviar una prueba. Necesita la migración `5c6d7e8f9a0b` |
| ~~Configuración · Integraciones · Nubefact~~ | ~~C-47~~ | **Retirado** (2026-11-26, C-55): Nubefact ya no se usa; la tarjeta y la vista «Qué se puede hacer» se eliminaron. Ver Facturación electrónica |
| Inventario · Insumos y Movimientos (2026-11-09, feature 0021) | C-48 | **Real**: marca, descripción y proveedores (varios por insumo: nombre, RUC, teléfono, dirección, cuenta) en el formulario y la ficha; unidad `L`. Compra en unidades de compra con precio obligatorio y vista previa del promedio ponderado; stock inicial con precio opcional. «Anular» con motivo en movimientos manuales y «Ver anulados». Necesita la migración `7e8f9a0b1c2d` |
| Inventario · Insumos y Recetas (2026-11-09, C-49) | C-49 | **Real**: código del producto del proveedor. En Recetas cada celda dice «Costo», «Insumos … · N min groomer (mano de obra)» y «Margen … de S/ … sin IGV», con leyenda de cómo leerla; el margen es precio sin IGV (÷ 1,18) − costo. Solo en Recetas |
| Inventario · Movimientos y Recetas (2026-11-09, C-50) | C-50 | **Real**: compra con la cantidad real (100 L) y el total pagado; «Editar» en movimientos manuales con motivo y «ver cambios» (historial antes → después). Recetas: % de costo y de margen sobre el precio sin IGV, textos más cortos y la vista usa todo el ancho (`data-wide` en el layout). Necesita la migración `8f9a0b1c2d3e` |
| Configuración · Integraciones · Intifact (2026-11-26) | C-55 `/admin/integrations/intifact*` | **Real**: API key y secreto del webhook enmascarados (vacíos = se conservan), RUC emisor, ambiente (prueba / producción según la key), momento de emisión (al realizarse el servicio, por defecto, o al confirmarse el pago), emisión automática de boletas en ese momento, correo al cliente y «Probar conexión» (lista las empresas de la cuenta, no emite). Muestra la ruta del webhook a registrar en el portal. Necesita las migraciones `0b1c2d3e4f5a` y `1c2d3e4f5a6b` |
| Finanzas · Gastos (2026-11-27) | C-65 `/admin/expenses*`, `/admin/vehicles*` | **Real**: gastos únicos, mensuales (hasta su fin) y anuales (÷ 12), con o sin IGV, categoría, vehículo opcional, proveedor y comprobante; editar y anular con motivo; filtros por período, categoría y vehículo con «En el período» (cuadra con el P&L). Pestaña Vehículos (placa única, activo) con «Ver gastos». Necesita la migración `3e4f5a6b7c8d` |
| Finanzas · Cierre mensual / P&L (2026-11-26) | C-56 `/admin/finance/pnl` | **Real** (sin «Demo»): elige el mes; estado de resultados con ventas sin IGV (de la boleta o estimadas si falta), insumos, mermas y ajustes de salida, mano de obra de receta y no utilizada, comisión de la pasarela, margen bruto y utilidad parcial; cada línea con su estado (real, estimado, parcial, no configurado) y enlace a su detalle (ventas, costeo por servicio con la versión de receta, movimientos, groomers, pagadas y canceladas) y a la ficha de la orden. Tiempo real vs receta, por cobrar y CSV. Las comisiones de tarjeta y Yape se ingresan en Parámetros generales → Finanzas. Pagos y conciliación y Variable groomer siguen como maqueta |
| Facturación electrónica (2026-11-26) | C-55 `/admin/invoicing/*` | **Real**: Por emitir (órdenes pagadas sin comprobante y listas según el momento de emisión, con el cliente sugerido y los intentos rechazados) con «Pre-emisión» por orden y «Emitir seleccionadas» (varias boletas juntas, hasta 50, con resumen y resultado por orden). Diálogo de emisión: datos del cliente con autocompletar, vista previa calculada por Intifact y emisión. Comprobantes (registro con filtros; detalle con líneas, PDF A4 / ticket, XML, CDR, actualizar estado y anular hasta 7 días). Clientes (usuarios con documento y empresas con RUC, con historial; alta y edición de empresas). Series (una activa por tipo, correlativo inicial). Reportes contables por mes (resumen de totales y de facturas en Excel, PDF en ZIP, registro de ventas PLE 14.1). En el detalle de la orden, bloque «Comprobante electrónico» |

- Los avisos de demo de CRM y Configuración salen según la marca `demo` de `nav-config.ts` (una sola fuente).
  Siguen demo: Recordatorios, Integraciones CRM, Roles y permisos, Finanzas · Pagos y Finanzas · Variable groomer
  (el aviso de Finanzas sale igual, por la marca del menú).
- Enlaces desde vistas demo a la ficha de un cliente de ejemplo muestran "cliente de ejemplo" (no es un UUID).
- `downloadCsv` pasó a `lib/csv.ts` (las vistas demo lo siguen importando de `lib/mock/finanzas`).

- Verificado (2026-10-29): `tsc`, `pnpm lint` (0 problemas) y `pnpm build` (con el `.env` de la otra copia como
  variables; esta copia no tiene `.env`). **Falta probar en navegador** contra un backend con estos cambios.
- Se borró `components/inventario/DemoInventoryProvider.tsx`; `lib/mock/inventario.ts` sigue (lo usan Finanzas y CRM demo).

## Decisiones de flujo (owner, 2026-10-04)

- **Compatibilidad con la API:** cambio directo a los nombres nuevos, sin capa de compatibilidad
  (los despliegues son frecuentes y repetibles).
- **Cancelar una orden pagada:** debe existir la opción de devolver el pago. Si la orden ya estaba
  programada para recoger y se cancela (p. ej. parada saltada), **no se devuelve**: se reagenda o
  queda como crédito a favor del cliente.
- **Reprogramar:** lo solicita el cliente; el admin lo acepta. El groomer no decide (es un empleado).
- **Un solo groomer:** los primeros 6 meses de operación habrá un único groomer. No invertir en
  selección o reparto entre groomers; por defecto se propone el que ya tenía la orden.
- **Estado `accepted`:** la app Groomer no llama a `/accept` y el backend permite `created → on_the_way`.
  El admin trata "orden `created` con `groomer_id`" como **asignada**; `accepted` se muestra si aparece,
  pero no se usa en el flujo.
- **Ruta del día por groomer:** se hará una vista en el admin (el orden de la ruta es `scheduled_at`).
- **Avisos al admin (saltos, demoras):** campana en el topbar. Sin carga para el servidor: consultar
  `unread-count` cada pocos minutos, solo con la pestaña visible. Push queda para más adelante.

- **Cerrar a mano:** el admin puede pasar una orden de `in_service` a `done` sin los pasos del servicio
  (p. ej. el groomer se quedó sin batería). La interfaz avisa y el botón dice "Cerrar a mano".
- **Idioma:** interfaz y rutas en español (`/dashboard/ordenes`, `/asignaciones`, `/groomers`,
  `/usuarios`, `/mascotas`, `/razas`, `/tienda`; las viejas redirigen en `next.config.ts`). Código y
  valores de la API se quedan como los define el backend. Todo texto para un valor de la API va en
  `lib/labels.ts`; los mensajes de error, en `lib/apiHelpers.ts`.

## Pendiente de confirmar con el owner

- [ ] Mascotas: el backend solo deja editar una mascota a su dueño. ¿El admin necesita editar
      fichas de clientes? Si sí, es un pedido al backend.

## Pedidos al backend (por enviar)

- Devolución del pago de una orden cancelada (hoy `/admin/orders/{id}/cancel` solo cambia el estado).
- Crédito a favor del cliente por una orden cancelada después de programada.
- Solicitud de reprogramación del cliente y aceptación del admin (hoy solo existe `/admin/orders/{id}/assign`).
- Filtro por fecha en `GET /admin/orders` (para la ruta del día).
- Filtro `?parent_order_id=` en `GET /admin/orders` (hoy el detalle trae todas las órdenes para encontrar los cargos extra).
- Nombre del cliente en `OrderOut` (hoy Órdenes trae todos los usuarios para mostrar nombres).
- `POST /notifications/read-all` (marcar todos los avisos como leídos; hoy el admin los marca uno por uno).

## Plan

| # | Fase | Prioridad | Riesgo |
|---|---|---|---|
| 0 | Preparación: entorno, specs, línea base | P0 | Bajo — **hecho** |
| 1 | Compatibilidad con la API nueva + interfaz en español | P0 | Alto — **hecho y probado** |
| 2 | Paradas saltadas: ver, reprogramar, cancelar ([0001](features/0001-paradas-saltadas/spec.md)) | P1 | Medio — **hecho y probado** |
| 3 | Detalle de orden ([0002](features/0002-detalle-orden/spec.md)) | P1 | Bajo — **hecho y probado** (fotos y demoras sin datos aún) |
| 4 | Órdenes legibles ([0003](features/0003-ordenes-legibles/spec.md)) | P2 | Bajo — **hecho y probado** |
| 5 | Campana de avisos ([0004](features/0004-campana-avisos/spec.md)) | P2 | Medio — **hecho y probado** |
| 6 | Ruta del día ([0005](features/0005-ruta-del-dia/spec.md)) | P2 | Medio — **hecho y probado** |
| 7 | Limpieza: un solo cliente HTTP, `Dialog`, lockfile, `middleware` → `proxy` | P3 | Medio — **hecho y probado** |
| 8 | Día reservado al asignar ([0006](features/0006-dia-reservado/spec.md)) | P1 | Bajo — **hecho** (build y lint; falta probar en navegador) |
| 9 | Precios por tipo de pelaje ([0007](features/0007-precios-por-pelaje/spec.md)) | P1 | Medio — **hecho y probado** |

Las fases 2 a 6 pasaron por spec → plan → tasks en `specs/features/`. La 7 es un refactor sin cambio
de comportamiento (no lleva spec, ver `paku-backend/specs/README.md`).

## Fase 7 — limpieza (2026-10-04)

- **Un solo cliente HTTP:** `lib/apiClient.ts` (`apiFetch`) con tokens en cookies, renovación de sesión
  compartida (varios 401 a la vez → un solo `/auth/refresh`) y salida a `/login` si no se puede
  renovar. `lib/api.ts` (`apiCall`, `ApiError`) se apoya en él. Ya no se guardan tokens en
  localStorage (se borran los que quedaban).
- **Corregido de paso:** con contraseña incorrecta el login recargaba la página sin mensaje (el 401 se
  trataba como sesión vencida). Ahora muestra "Email o contraseña incorrectos." Solo se intenta renovar
  si la petición llevaba token.
- `middleware.ts` → `proxy.ts` (Next 16; el build ya no avisa deprecación).
- Modales hechos a mano → `Dialog` de shadcn en Órdenes (2), Asignación, Groomers y Razas (2): cierran con
  Esc y mantienen el foco. El menú ⋯ de Órdenes es no modal para que abrir un Dialog desde él no deje la
  página bloqueada. "Close" → "Cerrar" en `Dialog` y `Sheet`.
- `pnpm lint`: **0 problemas** (antes 5 errores y 10 warnings).
- `package-lock.json` eliminado (el gestor es pnpm).
- Verificado con Playwright: protección de rutas, login (bien y mal), renovación con token vencido, cada
  modal (abrir, Esc, Cancelar, X), páginas restantes y cerrar sesión.

## Línea base técnica al empezar (2026-10-04, histórico)

- `pnpm build`: **pasa**. Aviso de Next 16: `middleware.ts` está deprecado, usar `proxy`.
- `pnpm lint`: **11 errores, 39 warnings**, todos previos a este plan.
  - `no-explicit-any`: `dashboard/pets/page.tsx` (6), `lib/apiClient.ts` (4).
  - `react-hooks/purity`: `components/ui/sidebar.tsx:611` (generado por shadcn).
  - Warnings: variables sin usar (`catch (_)`), `<img>` en vez de `next/image`.
- Hay dos clientes HTTP: `lib/apiClient.ts` (localStorage) y `lib/api.ts` (cookies + refresh).
- `package-lock.json` obsoleto junto a `pnpm-lock.yaml`.

Después de la fase 1: `pnpm lint` en **5 errores, 10 warnings**. Los 5 errores son previos y quedan
para la fase 7 (`lib/apiClient.ts` y `components/ui/sidebar.tsx`).

## Observaciones

- **Mascotas** antes listaba `GET /pets`, que devuelve las mascotas *del propio admin*, y sus
  formularios de crear/editar solo servían para esas. Ahora se busca un cliente y se ven sus mascotas
  (`GET /admin/users/{id}/pets`) en solo lectura. El peso se registra en Historial clínico.
- El buscador de clientes es un componente compartido: `components/owners/OwnerSearch.tsx`.
- En esta máquina el repo tiene `core.autocrlf=true`: en disco hay archivos CRLF, en git todo es LF.
