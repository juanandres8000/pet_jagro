# J Agro (repo pet_jagro) - Tablero gerencial

## Resumen
Sistema de gestión de picking y distribución para productos veterinarios. Demo funcional para presentación comercial.

## Stack
- Next.js 14+ (App Router)
- TypeScript
- Tailwind CSS
- Vercel AI SDK v5 + OpenAI GPT-4o
- Supabase PostgreSQL (feedback, token de HGINet, snapshots) vía `postgres.js`
- Deploy: Vercel

## Archivos Clave
- `app/api/chat/route.ts` → API del chat AI con OpenAI
- `app/api/feedback/route.ts` → API de feedback (GET/POST)
- `components/ChatWidget.tsx` → Widget de chat con useChat hook
- `lib/mockData.ts` → Datos simulados (orders, products, deliveries)
- `lib/pg.ts` → Cliente Postgres compartido (postgres.js). **Único punto de conexión**
- `lib/db.ts` → Conexión lazy; delega en `lib/pg.ts`
- `app/globals.css` → Tokens del tema (espejo de `tailwind.config.ts`)

## Módulos
Nav agrupado (`MENU_GROUPS` en `app/page.tsx`):
- **DIRECCIÓN**: Gerencia ← home del dashboard (tab por defecto)
- **COMERCIAL**: Clientes
- **COMPRAS**: Rotación de inventario (ver docs/ROTACION.md)
- App instalable (PWA): botón «Descargar app», ver "PWA" más abajo
- **FINANZAS**: Cartera, Vendedores, Descuentos (precio cero, ver docs/DESCUENTOS.md)

**OPERACIÓN (Picking, Inventario, Catálogo) está oculta**, no retirada: el grupo
va comentado en `MENU_GROUPS`, pero las ramas de render y los componentes siguen
montados y compilando. Descomentar ese bloque los devuelve al menú sin tocar nada
más. Es un patrón distinto al de los módulos retirados (ver más abajo), que sí
perdieron su rama de render.

El **Chat AI** existe pero está **oculto** — ver "Chat AI" más abajo.

Inventario y Catálogo son dos lecturas de la misma fuente (`/api/productos`) vía
el hook compartido `lib/hooks/useProductos.ts`. Sustituyeron a la antigua
Trazabilidad, que mezclaba ambas.

**Comodines del ERP**: `mapProductos` (`lib/hgi/mappers/productos.ts`) descarta
los códigos de `CODIGOS_COMODIN` — hoy sólo el `0` ("GENERAL"), un cajón de
sastre de HGINet que no es un producto real. Es el punto único que alimenta el
snapshot de catálogo, así que filtrar ahí cubre Inventario y Catálogo a la vez.
Ojo: el filtro corre al **construir** el snapshot, no al leerlo — el catálogo
cacheado en Supabase sigue trayendo GENERAL hasta el siguiente rebuild (TTL de
`HGI_CATALOG_TTL_MIN`, 15 min por defecto, o el cron de prewarm).

### Módulos retirados
Facturación, Liquidaciones y Trazabilidad se retiraron del producto. No tienen
entrada de nav ni rama de render, así que son inalcanzables. La app es una SPA
con estado de tab en `app/page.tsx` — no hay rutas de archivo que proteger.
Integraciones también salió del nav.

Como Facturación ya no existe, **`completed` es el estado terminal del picking**:
no hay transición a `ready_for_billing`. El Picking lista
`in_progress → pending → completed → ready_for_billing` (`PICKING_STATUSES` en
`PickingView`) para que ningún pedido desaparezca de la vista sin destino;
`ready_for_billing` se conserva sólo como lectura de estados heredados.

## Chat AI — OCULTO INTENCIONALMENTE

**No se renderiza.** `app/page.tsx` ya no monta `<ChatWidget />`, así que el
botón flotante no existe en el UI.

**Por qué**: el chat responde sobre `lib/mockData.ts` — `app/api/chat/route.ts`
y `lib/ai-functions.ts` importan de ahí. Con los 5 módulos ya sobre data real de
HGINet, era lo único que quedaba contradiciendo la política de **cero mock
visible**: un asistente inventando pedidos y stock junto a tablas con cifras
reales es peor que no tener asistente. Se oculta en vez de borrarse porque la
migración a data real está planeada para el próximo sprint.

**La ruta también está cerrada**: `/api/chat` responde **503** con
`{ ok: false, mensaje: 'Chat deshabilitado temporalmente' }` sin invocar GPT-4o.
Quitar el widget sólo quitaba la UI; el endpoint seguía siendo público y
cualquiera podía gastar tokens para recibir datos inventados. El guard corre
antes de leer el body, así que no se consume nada.

**Nada se borró**: `components/ChatWidget.tsx`, `app/api/chat/route.ts` y
`lib/ai-functions.ts` siguen en el repo y compilan. El handler original está
íntegro debajo del guard.

**Para reactivarlo** (sprint de migración), en este orden:
1. Migrar `lib/ai-functions.ts` y el system prompt a HGINet — si no, el mock
   vuelve a la pantalla.
2. `CHAT_ENABLED=true` en el entorno (Vercel). Sin la variable la ruta está
   apagada: el default es 503, no hace falta tocar nada para mantenerlo off.
3. Volver a montar `<ChatWidget />` en `app/page.tsx`.

Detalle a limpiar en esa migración: el quick chip "¿Pedidos para zona Norte?"
(`ChatWidget.tsx`) asume zonas que HGINet no trae — ver "Zonas de entrega".

### Implementación (para el sprint de migración)
- Hook `useChat` de `@ai-sdk/react`
- Transport: `DefaultChatTransport` con api `/api/chat`
- API en `/api/chat/route.ts`
- Modelo: `gpt-4o`
- Usa `convertToModelMessages` para convertir UIMessage[] a ModelMessage[]
- Respuesta: `toUIMessageStreamResponse()`
- Recibe contexto de mockData (orders, products, deliveries)
- Capacidades: búsqueda por ID parcial, cliente, zona, mensajero, stock bajo, liquidaciones

### Quick Chips (Sugerencias)
- Aparecen cuando el chat está vacío
- 5 sugerencias predefinidas con iconos
- Click envía la pregunta directamente
- Definidas en array `suggestions` en ChatWidget.tsx

### Feedback System
- Botones 👍👎 debajo de cada respuesta del asistente
- Se guarda en Supabase PostgreSQL tabla `chat_feedback`
- API `/api/feedback`:
  - `POST`: guarda feedback (messageId, userMessage, assistantResponse, rating)
  - `GET`: lista últimos 50 feedbacks
  - `GET ?type=stats`: retorna {upvotes, downvotes, total}

### Widget de Stats
- Muestra "✨ X% útil" en el header del chat
- Solo visible si hay al menos 1 feedback
- Se actualiza al dar feedback
- Tooltip muestra total de valoraciones

## Autenticación (Supabase Auth)

### Entrada desde el panel de JumpLight

Al abrir la tarjeta en admin.jumplight.co, el equipo de JumpLight entra sin contraseña: el panel firma un
pase de 60 s y lo manda por POST a `/auth/panel`. Aquí solo está la llave pública (`lib/auth/pase.ts`,
copia literal del repo jumplight), que no sirve para fabricar pases. La lista de quién puede entrar es
la variable `PANEL_CORREOS` (no en el código: este repo es público). Pase inválido → `/login` normal; el login de los demás no cambia.
Necesita `SUPABASE_SERVICE_ROLE_KEY` en Production (Sensitive, nunca `NEXT_PUBLIC_`): genera y consume un
magic link en el servidor, sin enviar correo. Ojo: `generateLink` crea la cuenta si no existe; por eso la lista.
Protocolo, rotación y reversa: `docs/ENTRADA-AUTOMATICA.md` del repo jumplight. Para quitarla basta borrar la ruta.

### Acceso con contraseña

- `middleware.ts` exige sesión en todo: páginas → `/login?next=`, `app/api/*` →
  401 JSON. Públicas: `/login`, `/auth/*` y `/api/hgi/refresh` (crons, sólo
  `CRON_SECRET` / `x-hgi-refresh-secret`).
- Login y logout: server actions en `app/(auth)/login/actions.ts`. Cierre por
  inactividad a los 30 min: `components/inactivity-guard.tsx`.
- **Registro público deshabilitado.** Sólo entra quien tenga cuenta.

### Usuarios e invitaciones
Los usuarios se crean con **Authentication → Users → "Invite user"**. El correo
lleva a `/auth/callback`, que abre sesión y manda a `/auth/definir-contrasena`;
al guardar entra a `/`. Enlace inválido o vencido → `/login?error=enlace`.

Configuración que vive en el dashboard de Supabase (no en el repo):

1. **Authentication → URL Configuration**
   - Site URL: `https://pet-jagro.vercel.app`
   - Redirect URLs: `https://pet-jagro.vercel.app/auth/callback` y
     `http://localhost:3066/auth/callback`
2. **Authentication → Emails → plantillas "Invite user" y "Reset password"**:
   el enlace debe ser
   `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=invite`
   (y `type=recovery` en la de reset). **No usar `{{ .ConfirmationURL }}`**: con
   la plantilla por defecto Supabase devuelve los tokens en el `#hash` de la URL
   (flujo implícito), que el servidor no ve, y la invitación termina en el login
   sin sesión. PKCE (`?code=`) tampoco sirve para invitaciones: las inicia el
   administrador, así que no hay `code_verifier` en el navegador del invitado.
   El callback acepta `?code=` sólo para flujos que inicie la propia app.
3. **Authentication → Sessions**: `sessions_inactivity_timeout = 1800` (el
   guard del cliente no corre con la pestaña cerrada).

## Base de Datos (Supabase PostgreSQL)

Proyecto Supabase `pet-jagro` (ref `fxsbraeqgxlcdlpwtgdr`, región `us-east-1`,
PG 17). Migró desde Neon; **Neon quedó abandonado, no se toca**.

### Driver: postgres.js, no @neondatabase/serverless
`lib/pg.ts` es el **único punto de conexión** — `getSql()` memoizado a nivel de
módulo. El resto (`lib/db.ts`, `lib/hgi/tokenStore.ts`, `lib/hgi/snapshotStore.ts`,
`app/api/feedback/route.ts`) lo importa. La interfaz es la misma que la de
`neon()`: tagged template que devuelve un array de filas.

Tres cosas que **no** son cosméticas y no deben tocarse:

- **El memo es obligatorio.** `neon()` hablaba HTTP y era stateless: crear un
  cliente por llamada salía gratis. postgres.js abre TCP — un pool por
  invocación agota el pooler. Un cliente por lambda (pool de `MAX_CONEXIONES` = 3,
  detrás de la cola de `conCola`; ver trampa nº 2).
- **`prepare: false` es obligatorio.** El pooler de Supabase en modo
  *transaction* (6543) no soporta prepared statements. Sin esto los queries
  revientan con `prepared statement ... already exists`.
- **`timestamptz` llega como `Date`**, no como string (Neon devolvía string).
  `new Date(...)` traga ambos, pero los tipos en `tokenStore`/`snapshotStore`
  dicen `string | Date` a propósito.

Ya no hace falta `fetchOptions: { cache: 'no-store' }`: existía porque el driver
de Neon iba por `fetch` y Next.js cachea `fetch` por defecto. Sobre TCP no aplica.

Cualquier ruta que toque la BD debe declarar `export const runtime = 'nodejs'`
— postgres.js abre TCP y no corre en edge.

**Trampa al comentar queries**: un `//` dentro de un `` sql`...` `` viaja como
texto a Postgres y da `syntax error`. `tsc` y `next build` no lo detectan (es
texto dentro de un string). Los comentarios van **arriba** del template.

### Cartera: `SaldoFinal` es saldo de CIERRE por periodo — nunca sumar periodos

**`periodo='*'` en `Cartera/Obtener` y en `Cartera/ResumenPorClases` devuelve una
fila por documento Y POR MES.** `SaldoFinal` (y el `Saldo` de ResumenPorClases) es
el saldo al cierre de ese mes. Sumar las filas multiplica la deuda por los meses
que el documento estuvo abierto: **medido, ~6x**.

La evidencia — factura 196509, tercero 900323135, 2026. Tres filas idénticas
salvo tres campos:

| Periodo | SaldoInicial | ValorGeneradoPeriodo | SaldoFinal |
|---|---|---|---|
| 6 | 0 | **1.793.018** | 1.793.018 |
| 7 | 1.793.018 | 0 | 1.793.018 |
| 8 | 1.793.018 | 0 | 1.793.018 |

El `ValorGenerado` sólo aparece en el 6: la factura se emitió ese mes y en los dos
siguientes se arrastra sin pagar. **Es UNA deuda, no tres.**

Lo que costó: el titular de Cartera decía **15.766.172.168** cuando el real era
**2.577.420.853**. Y no salvaba comparar con la otra fuente, porque
`ResumenPorClases` con `periodo='*'` estaba inflado igual (15.404.367.512 = la
suma de sus periodos). Las dos cifras "cuadraban" entre sí porque estaban mal de
la misma forma. El DSO lo delataba: 439 días en vez de ~72.

**La regla**: el saldo vigente es el `SaldoFinal` del **último periodo con cierre
real**, detectado dinámicamente en `lib/hgi/periodoVigente.ts`
(último periodo con `ValorGeneradoPeriodo != 0`). Nunca la suma de periodos y
nunca la suma de años — sumar 2023-2026 daba 28.528.773.031, porque el "abierto al
cierre de 2023" incluye deuda pagada en 2024.

Tres cosas que hay que saber para no re-romperlo:

- **Cada periodo YA incluye los documentos viejos.** El `minFecha` de los 8
  periodos de 2026 es `2020-01-01`. Un periodo solo es la cartera abierta
  completa; no falta nada por traer de años anteriores.
- **El periodo puede ser puro arrastre.** El ERP pre-genera la apertura del mes
  siguiente: el periodo 8 de 2026 traía 3.903 filas y 2.122 M con **0** filas con
  `ValorGeneradoPeriodo != 0`, **0** con `ValorPagadoPeriodo != 0` y **0** con
  `SaldoInicial = 0`. Por eso la detección exige actividad, no sólo que el periodo
  exista.
- **El periodo 13 es el cierre anual**, no un mes: en 2025 viene idéntico al 12.
  Queda fuera porque la búsqueda arranca en el mes en curso.

Si alguien necesita la serie mensual, hay que pedir **cada periodo por separado y
jamás sumarlos**. Es el bug que se reintroduce buscando exactamente eso.

### P&G: ventanas, no días sueltos — y el costo llega tarde

**Fuente**: `DocumentosContables/Obtener` por **ventanas** `[desde, hasta]`.
Mensual para meses cerrados, diaria para el refresco. No es indiferente: cada
respuesta incluye el pseudo-documento entero, así que un mes completo son 107 MB
y 30 días sueltos del mismo mes son ~1,2 GB. El plan de cuentas sale de
`PlanContable/ObtenerPCGA` (801 cuentas, 417 hojas). **NIIF es superset del PCGA
(807/421) y se ignora**: en los movimientos, `CuentaNIIF` y `CuentaPCGA` son
idénticas cuando ambas vienen pobladas (32.270 casos, 0 divergencias) y hay 1.160
líneas con sólo PCGA, ninguna con sólo NIIF.

**Descartar SIEMPRE `IdComprobante = "0"`.** No es un documento: es el volcado de
saldos por cuenta y tercero que el ERP adjunta a *cualquier* rango — ~45k filas,
~95 % del body, con `Debito = 0`, `Credito = 0` y `SaldoAnterior` poblado.
Contarlo como movimiento triplica el conteo de líneas.

**La PK de `pyg_movimiento` es el `Id` de línea de HGINet**, único global
(verificado: 126.427 Id distintos sobre 126.427 líneas en junio). La reingesta es
idempotente por `ON CONFLICT (id)`.

**Nunca borrar por fecha.** La sustitución va por
`(ventana_desde, ventana_hasta, lote <> actual)`: cada ventana sólo puede borrar
lo que ella misma produjo. El motivo es el **spillover** — una consulta de junio
devuelve 958 líneas fechadas `2026-07-01`, la apertura del mes siguiente. Se
guardan con su `fecha` REAL, así que caen en el mes correcto solas, y
`lineas_fuera_ventana` las deja auditables. Borrar por `fecha` arrasaría filas que
pertenecen legítimamente a otra ventana.

**Naturaleza** (vive en `migrations/008_pyg_vistas.sql`, no re-descubrir): clase 4
= créditos − débitos; clases 5 y 6 = débitos − créditos. **`periodo <> 13`**: el 13
es el cierre anual y duplicaría diciembre. Las clases 7, 8 y 9 no existen en este
plan — es una comercializadora.

**El costo de ventas llega tarde, y eso no es un bug del código.** El asiento
`COSTO DE VENTA <MES>` (comprobante **27**, docs correlativos 76=abr 77=may
78=jun 79=jul) existe desde el día del cierre **pero en cero** hasta que el
contador lo valoriza. Medido en 2026: sólo abril está valorizado. Por eso
`pyg_mensual` usa la 6135 si es distinta de cero y si no cae a
`hgi_ventas_mensual.costo` marcando **`costo_es_fallback`**, y el cron
`pyg_cierres` re-consulta el último día de esos meses cada 6 h para apagar el
flag solo cuando el contador valorice.

**`contable` y `fallback` NO son intercambiables.** En abril, el único mes
valorizado, el costo contable (1.803.730.691) queda **15 % por debajo** del
operativo del Gerencial (2.133.595.617). Sin explicación del contador, mezclar las
dos fuentes en una serie inventa una discontinuidad.

**Integridad: consultar `/api/pyg`, nunca `pyg_mensual` directo.** La vista agrupa
lo que haya y **sí tiene filas de meses incompletos**, alimentadas sólo por
spillover: llegó a mostrar julio con −1.689 M a partir de 958 líneas del día 1 más
el fallback de costo. El endpoint sólo expone meses con **ventana mensual `ok`** en
`pyg_ventana_control`; un mes sin ella responde `completo: false` y **sin cifras**.

**Descuadres de partida doble conocidos** — se muestran cuando
|diferencia| ≥ 1.000; menores se silencian como redondeo. `/api/pyg` expone la
igualdad exacta en `integridad.cuadraPartidaDoble`, la `diferencia` y
`alertaPartidaDoble` (el umbral, `UMBRAL_ALERTA_PARTIDA_DOBLE` en el route), que
es lo que decide si la vista avisa:

| Mes | Diferencia | Qué se sabe | ¿Avisa? |
|---|---|---|---|
| 2026-07 | **90.583** | Vive en los asientos del 1 de julio; el mismo importe aparecía en el spillover que trajo la ventana de junio | Sí |
| 2026-05 | **−6** | Casi con seguridad redondeo del ERP | No (bajo el umbral) |

Junio y abril cuadran al peso con la misma lógica, así que no es un error de
agregación. **Pendiente de explicación del contador.**

**Crons** (`vercel.json`): `pyg_cuentas` diario, `pyg_dia` 3 veces al día (11, 17
y 23 UTC; últimos 7 días, los más viejos primero), `pyg_cierres` cada 6 h y
**`pyg_backfill` cada hora de 02 a 09 UTC en el minuto :47** (`47 2-9 * * *`).
`pyg_backfill` ya no es temporal: es el **cierre automático de mes**. Cada corrida
ingesta UNA ventana mensual, la del mes cerrado MÁS ANTIGUO sin ventana mensual
`ok`; sin pendientes no llama a HGINet. Sin él el P&G se quedó en julio-2026
(ago-nov sólo tenían ventanas diarias). `&mes=YYYY-MM` fuerza un mes a mano.

**Una ventana mensual purga las diarias de su mes** (paso 0, `escribirMovimiento`
en `pygIngest.ts`): borra las líneas de ventanas diarias con fecha dentro del mes
que la respuesta ya no trae (documentos regrabados con `id` nuevos o anulados
después de salir de los 7 días de `pyg_dia`). Guard: si la respuesta trae menos
del 50 % de las líneas que el mes ya tiene (o 0), aborta sin escribir y deja el
error en `pyg_ventana_control`. Respaldo previo de ago-nov-2026 en
`__bak_pyg_movimiento_2026_08_11`.

**En local, `hgiGet` no sirve.** `hgiGetInternal` abre con `getConfig()`, que exige
las cinco variables HGI —incluidas `HGI_USUARIO` y `HGI_CLAVE`, que viven sólo en
Vercel— **sólo para leer `baseUrl`**, aunque el token esté cacheado y no haya nada
que autenticar. Para probar desde local hay que inyectar un fetcher que lea el
token vigente de `hgi_token` con un SELECT y haga el GET directo (ver
`scripts/pyg-ingest-ventana.ts`). **Nunca llamar `/Api/Autenticar` a mano**: HGINet
admite un solo token vigente por usuario y autenticar desde una máquina de
desarrollo se lo arrebata a producción.

### Descuentos diferenciados (precio cero) — docs/DESCUENTOS.md
Menú Finanzas → Descuentos (`/descuentos`). Tablas propias `dd_linea`,
`dd_venta_agregado`, `dd_ventana_control` (migración 012, con RLS); no escribe en
ninguna otra. Cron `?dataset=descuentos` 3 veces al día (11, 17 y 23 UTC), ventanas MENSUALES.

- **Precio cero** = línea de factura con `ValorTotalDetalle = 0` y cantidad > 0
  (no notas crédito). HGINet lo registra a costo pleno sin ingreso: NO es descuento.
- **Compras sí salen de `ObtenerDetalleReporte`**, pero con `tipo_documento=0` y
  `codigo_transaccion` EXPLÍCITO (40 compra, 45 compra precio cero, 33/32 bonificados,
  05 nota débito). Con `*` devuelve pedidos. `Api/Transacciones/Obtener` lista las 65.
- El descuento al pagar (14352290) sale de `pyg_movimiento` y sólo se suma en meses con
  ventana mensual ok del P&G; si no, la vista dice "Sin dato" (nunca $ 0).
- El store NO crea tablas (nacerían sin RLS): si falta la 012, falla con mensaje claro.
- Un `?dataset=` desconocido en `/api/hgi/refresh` cae a reconstruir TODO: cualquier
  dataset nuevo necesita su rama antes de añadir el cron.
- `npm test` corre los tests (node:test, sin dependencias).
- **Pagos confirmados** (migración 013, `dd_pago`): facturación/contabilidad registran
  factura por factura cómo pagó el laboratorio. Quién: `lib/hgi/descuentos/permisos.ts`
  + env `DESCUENTOS_REGISTRADORES`. Sin la 013 la vista funciona como antes.

### Rotación de inventario — docs/ROTACION.md
Menú Compras → Rotación (`/rotacion`). Tablas `rot_*` (migración 014, RLS). Cron
`?dataset=rotacion` (:02 y :32), ventanas mensuales + foto de existencias.
- Validado contra el informe de rotación de HGI: entradas/salidas 2.256/2.256 idénticas.
- **El signo de CantidadDocumento NO da la dirección**: la da el código (`TRANSACCIONES`
  en `lib/hgi/rotacion/mappers.ts`). Un código nuevo hace fallar la ventana a propósito.
- Inicial/final se calculan hacia atrás desde la existencia actual: hacen falta todos
  los meses desde el inicio del periodo hasta hoy.
- Rotación por bodega; existencia/cobertura/sugerido/estado a nivel empresa.

### Disponibilidad para tiendas — docs/DISPONIBILIDAD.md
Inventario → pestaña «Disponibilidad para tiendas» (`/disponibilidad`), junto a Rotación.
Lo que Jotagro puede ofrecer a Kanu y Tierragro. `/api/disponibilidad` SÓLO LEE
(`rot_saldo`, `rot_lote`, `rot_producto` y el snapshot `catalog`; nunca reconstruye).
- Reglas de Jotagro (22-dic-2026) = defaults en `lib/hgi/disponibilidad/armar.ts` y en
  `DisponibilidadView`: Precio 2, sólo bodega 01 (negativo en la 01 = no hay), vencidos
  restados, códigos «PRODUCTO IVA» fuera. `?bodegas=todas` es explícito, no el default.
- El catálogo guarda ahora las 8 listas (`precios`) y `tieneEan`; snapshots viejos sólo lista 1.
- CSV con `&formato=csv`.

### Navidad (look de temporada) — lib/temporada.ts
Del 1 al 31 de diciembre (hora de Colombia) los layouts `(app)`, `(auth)` y `cuenta`
ponen `data-tema="navidad"` en un envoltorio sin caja (`components/Temporada.tsx`);
el 1 de enero vuelve el look normal SOLO, sin desplegar. Mismo diseño que Liberty
Funding: estilos bajo `[data-tema="navidad"]` al final de `app/globals.css`, arte en
`public/navidad` (SVG de Liberty). Login: claro siempre, acento arándano, guirnalda y
ramas; app: menú verde pino con ramas, ítem activo arándano, guirnalda en el
encabezado y chip «Faltan N días para Navidad». `(auth)/layout` llama `connection()`
para que la fecha se evalúe por petición y no al compilar. Para quitarlo: borrar el bloque CSS.

### Conciliador (en construcción) — components/ConciliadorView.tsx
Pestaña Finanzas → Conciliador con 🚧. Todos la ven con el aviso «Construcción en
proceso: no usar aún»; se abre sólo con clave (`CONCILIADOR_CLAVE` en Vercel, por
defecto 1127), validada en `/api/conciliador/acceso` (cookie httpOnly 12 h, HMAC del
id de usuario). Muestra el avance (`lib/conciliador/avance.ts`). El conciliador real
vive en el repo `conciliador-jotagro` y entrará como multi-zona (`/conciliador/*`).

### PWA (app instalable) — components/InstalarApp.tsx
El tablero se instala como app: `app/manifest.ts`, íconos en `public/icons` (+ `app/apple-icon.png`),
`public/sw.js` y `public/offline.html`. El service worker **no guarda datos**: sólo la página sin
conexión; navegación y APIs siempre a la red con la sesión. Botón «Descargar app» (pasos para iPhone,
Android y computador; «Instalar ahora» cuando Chrome/Edge emiten `beforeinstallprompt`) en la barra
del celular, el menú lateral y el login. El middleware deja pasar `manifest.webmanifest`, `sw.js` y
`offline.html` sin sesión; `next.config.mjs` sirve `sw.js` sin caché. Si se cambia `sw.js`, subir `CACHE`.

### Regla dura: nunca probar escrituras contra un dataset real

**Cualquier prueba que escriba en `hgi_snapshot` va contra un dataset desechable
`__test_<algo>`, nunca contra `clients`, `cartera`, `clases`, `ventas`, `recaudo`,
`catalog` ni `pedidos`.** Crear la fila, probar, y borrarla al final:

```sql
INSERT INTO hgi_snapshot (dataset, data, built_at, source_counts)
VALUES ('__test_guard', '[]'::jsonb, NOW(), '{}'::jsonb);
-- … prueba …
DELETE FROM hgi_snapshot WHERE dataset = '__test_guard';
```

No es teórico: probando el guard de snapshots vacíos se escribió una fila de
prueba encima de las 1.271 reales de `clases`. Se recuperó sólo porque el rebuild
contra HGINet funcionó a la primera — es decir, salió bien por suerte, no por
diseño. Un dataset cuyo rebuild sea lento, esté sin permisos o dependa de un
endpoint caído se queda roto hasta que alguien lo note.

Los datasets `__test_*` no están en el tipo `Dataset` ni en `ALL`, así que ningún
cron los toca y no aparecen en ninguna vista.

### RLS en public: activado, sin policies (migrations/010_rls_public.sql)
Todas las tablas de `public` tienen RLS **sin policies**: `anon` y
`authenticated` (lo que expone PostgREST con la anon key) no ven ni escriben
nada. La app no se entera porque se conecta por `DATABASE_URL` como `postgres`,
dueño de las tablas y con `BYPASSRLS` — por eso NO se usa `FORCE ROW LEVEL
SECURITY`. Las vistas (`pyg_mensual`, `pyg_saldo_cuenta`) llevan
`security_invoker = true`: sin eso corren como su dueño y filtran las tablas.

**Tabla o vista nueva en public ⇒ su `ENABLE ROW LEVEL SECURITY` (o
`security_invoker`) en la misma migración.** Los `ensureTable` crean tablas sin
RLS.

### Trampas del pooler

Las dos nacieron de `max: 1` + pooler en *transaction mode*. Las
dos se manifiestan como **la ruta colgada hasta el timeout**, sin error ni log:
en `pg_stat_activity` el backend aparece `state=active` con
`wait_event=Client/ClientRead` — la query ya corrió y Postgres espera al cliente.

**1. `ensureTable` memoiza la PROMESA, no un booleano.**
```ts
let tablePromise: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!tablePromise) {
    tablePromise = crearTabla().catch((err) => {
      tablePromise = null; // permite reintentar si falló
      throw err;
    });
  }
  return tablePromise;
}
```
Con un `let tableReady = false`, dos llamadas concurrentes ven `false` las dos y
emiten **dos** `CREATE TABLE IF NOT EXISTS`. Cada uno pide un lock
`ACCESS EXCLUSIVE` y, sobre la única conexión, el segundo espera al primero
mientras el primero espera turno en el pipeline. Deadlock.

Sólo se dispara cuando la tabla **no existe todavía**: con la tabla creada el
`IF NOT EXISTS` sale barato por NOTICE. Por eso vivió latente en
`snapshotStore` y `tokenStore` — y por eso reventó al estrenar
`hgi_ventas_mensual`. Aplicado ya en los tres stores; cualquier store nuevo debe
copiar el patrón.

**2. Pipelining + Supavisor en modo transaction: lo resuelve la cola de `lib/pg.ts`.**
La causa: cuando todas las conexiones del pool están ocupadas, postgres.js
**encadena** queries en el socket de una ocupada sin esperar respuesta (hasta
`max_pipeline` = 100), y con `prepare: false` cada query con parámetros sale como
Parse+Describe+Flush **sin Sync**. Supavisor suelta el backend en cada
ReadyForQuery, y lo encadenado puede quedar en un backend que espera el resto
para siempre. Con el antiguo `max: 1` bastaban dos queries a la vez en la misma
instancia: un `Promise.all` de lecturas, o **dos rutas atendidas por la misma
instancia** (Fluid compute), p. ej. `/api/inicio` + `/api/rotacion`.

El arreglo (`conCola` en `lib/pg.ts`): pool de 3 conexiones y un semáforo de 3
permisos por instancia. Cada query de primer nivel y cada `sql.begin` toman un
permiso mientras viven, así que el pool siempre tiene una conexión libre y
**nunca encadena**. Medido por 5432 en el protocolo: antes hasta 6 queries en
vuelo sobre un socket; ahora 1 por conexión (`tests/pg.test.ts`, opt-in con
`PG_DB_TEST=1`).

- **No** se usa `max_pipeline: 0` del driver: corta `execute` antes de
  `onexecute`, que es lo que reserva la conexión de `sql.begin`, y la
  transacción revienta con `UNSAFE_TRANSACTION`.
- Dentro de un `sql.begin`, usar **siempre** `tx`. Esperar una query del `sql`
  de fuera dentro de la transacción toma un segundo permiso; con los tres
  tomados así, se bloquea.
- `lib/inicio` (Inicio y la frescura del encabezado) no tiene cola propia: usa
  la de `lib/pg.ts`. Sólo conserva el single-flight de `armarInicio`, que evita
  armar Inicio dos veces a la vez (ahorro de lecturas, no seguridad).
- Las lecturas en serie siguen siendo lo recomendado (son rápidas sobre índice
  y no compiten por los 3 permisos); `Promise.all` ya no cuelga, sólo espera
  turno. Para llamadas **a HGINet** el `Promise.all` siempre fue válido.

**3. El DDL va por session mode (5432), no por el pooler (6543).**
Crear una tabla nueva a través del pooler en transaction mode se cuelga. Aplicá
la migración por `5432` (misma URL, otro puerto) y dejá el `ensureTable` como
red de seguridad idempotente:
```
node -e "... postgres(process.env.DATABASE_URL.replace(':6543/', ':5432/')) ... sql.unsafe(ddl)"
```

### Tablas
`hgi_token` (001), `hgi_catalog_snapshot` (002, huérfana desde la 003),
`hgi_snapshot` (003), y `chat_feedback` (init-on-use, sin migración):

```sql
CREATE TABLE chat_feedback (
  id SERIAL PRIMARY KEY,
  message_id TEXT NOT NULL,
  user_message TEXT,
  assistant_response TEXT,
  rating TEXT CHECK (rating IN ('up', 'down')),
  created_at TIMESTAMP DEFAULT NOW()
);
```
- Conexión lazy en `lib/db.ts` para evitar errores en build
- Las migraciones son idempotentes (`IF NOT EXISTS` / `ON CONFLICT DO NOTHING`)

## Variables de Entorno
```
OPEN_AI_KEY=sk-proj-...
DATABASE_URL=postgresql://postgres.<PROJECT_REF>:<PASSWORD>@aws-0-us-east-1.pooler.supabase.com:6543/postgres
```
**Notas:**
- `OPEN_AI_KEY` usa guión bajo, no `OPENAI_API_KEY`
- `DATABASE_URL` es la connection string de Supabase. **Usa siempre el pooler**,
  no el host directo. Dos detalles que el dashboard hace fácil equivocar:
  - **Host**: `aws-0-us-east-1.pooler.supabase.com`. El host directo
    (`db.<PROJECT_REF>.supabase.co`) es **IPv6-only** y las lambdas de Vercel
    tienen egress IPv4 → no resuelve. Ojo: es `aws-0`, no `aws-1`
    (`aws-1` responde `tenant/user not found`).
  - **Usuario**: `postgres.<PROJECT_REF>`, no `postgres` a secas. El pooler
    (Supavisor) enruta por el tenant que va en el usuario.
  - **Puertos**: `6543` = transaction mode → es el que usan la app y Vercel.
    `5432` sobre el mismo host = session mode → úsalo para migraciones (DDL
    multi-sentencia).
  - Si la contraseña trae `@ : / ?`, URL-encódala.
- `CHAT_ENABLED` apaga/enciende `/api/chat`. **Sin definir = apagado (503)**,
  que es el estado actual a propósito (ver "Chat AI"). Sólo `CHAT_ENABLED=true`
  la reactiva.
- Las credenciales de HGINet (`HGI_BASE_URL`, `HGI_USUARIO`, `HGI_CLAVE`,
  `HGI_COD_COMPANIA`, `HGI_COD_EMPRESA`) viven **sólo en Vercel**. En local
  `.env.local` suele tener nada más `DATABASE_URL`, así que las vistas leen del
  snapshot de Supabase que puebla el cron: los rebuilds contra HGINet no se pueden
  ejercitar localmente.
- Cadencias: `ventas`, `recaudo`, `clients`, `pyg_dia` y `descuentos` corren 3 veces
  al día (11, 17 y 23 UTC = 6 am, 12 m y 6 pm Bogotá). El TTL por defecto de
  `/api/ventas`, `/api/recaudo` y `/api/clientes` (`HGI_VENTAS_TTL_MIN`,
  `HGI_RECAUDO_TTL_MIN`, `HGI_CLIENTS_TTL_MIN`) es 780 min, para cubrir las 12 h
  entre la corrida de las 23:00 y la de las 11:00 sin que una visita dispare el rebuild.

## Tema Visual
Estilo sobrio de tablero. **Un solo acento: verde.** Desde el layout nuevo hay
**un solo estilo** en toda la app: los tokens históricos (`cream`, `surface`,
`ink`, `accent`, `warn`, `danger`) apuntan a la paleta nueva, así que las vistas
existentes la heredan sin tocarlas. El login (JumpLight) no cambia.

Tokens en `tailwind.config.ts` (espejados como CSS vars en `app/globals.css`).
**Usa las clases de Tailwind — no metas hex sueltos en componentes.**

| Token | Alias del shell nuevo | Hex | Uso |
|---|---|---|---|
| `cream` | `fondo` | `#F6F7F4` | Fondo de la app |
| `surface` | `tarjeta` | `#FFFFFF` | Cards, tablas, sidebar |
| `surface-hover` | | `#F0F3EE` | Hover de fila / de botón |
| `surface-muted` | | `#EBEFE8` | Headers de tabla, paneles, tracks de barras |
| `line` | `borde` | `#E1E5DE` | Bordes y divisores |
| `ink` | `texto` | `#17211B` | Texto principal |
| `ink-muted` | `texto-2` | `#5B665F` | Texto secundario |
| `ink-faint` | | `#616B64` | Texto terciario (antes `#9A968C`, 2,9:1: no llegaba a 4,5) |
| `accent` | `verde` | `#1F5A43` | Activo, links, botones primarios, KPIs |
| `accent-dark` | `verde-oscuro` | `#123A2A` | Texto sobre `accent-soft` |
| `accent-soft` | `verde-suave` | `#E7F0EA` | Ítem activo del menú, chip de frescura |
| `warn` / `warn-soft` | `ambar-texto` / `ambar-suave` | `#6B4700` / `#FCF2DA` | «Esta semana», frescura vieja |
| `danger` / `danger-soft` | `rojo` / `rojo-suave` | `#A3302A` / `#FBEAE8` | «Urgente» (texto de chip `rojo-chip` `#8A211C`) |
| | `azul-texto` / `azul-suave` | `#1D4F8C` / `#E8F0FA` | «Para saber», «Pronto» |

Contraste de todos los pares de texto ≥ 4,5:1 (texto/fondo 15,4; texto-2/tarjeta
6,0; ámbar 7,5; rojo-chip 7,8; azul 7,2). Radios: 14 px tarjetas
(`rounded-tarjeta`), 10 px campos (`rounded-campo`), píldoras 999 px. Objetivos
táctiles de 44 px mínimo (`min-h-toque`).

Escala de superficies, de clara a oscura: `surface` → `cream` → `surface-hover`
→ `surface-muted`. `surface-muted` es un paso más oscuro que `cream` a
propósito, para que se lea también sobre el fondo de la app.

### Encabezado: un solo H1 por pantalla
El encabezado del shell (`components/AppShell.tsx`) es el ÚNICO `<h1>`: lleva el
nombre de la sección del menú (Ventas, Cobros, Inventario, Clientes, Resultados,
Descuentos de laboratorios, Conciliación bancaria) y el indicador de frescura. En
Inicio el H1 es el saludo. `PageHeader` ya no pinta H1: su `title` queda como
`aria-label` y conserva subtítulos (periodo, fecha de corte) y acciones. En
Ventas, la pestaña que antes se llamaba «Gerencia» se llama **«Resumen»**.

### Zonas de entrega: retiradas de la UI
No hay badge de zona en ningún módulo. Las 6 `DeliveryZone` son herencia de la
era mock: los 145 pedidos de HGINet traen `zona.nombre = "GENERAL"`, que
`toDeliveryZone` (`lib/hgi/adapters/pedidoToOrder.ts`) no mapea, así que
`customer.zone` es siempre `undefined` con data real.

Lo que queda y por qué: el tipo `DeliveryZone` y los campos `customer.zone` /
`Messenger.assignedZone` siguen existiendo porque `lib/mockData.ts` y
`lib/ai-functions.ts` (chat AI) los leen. Cuando el chat migre a data real,
son candidatos a borrarse con ellos. El adaptador conserva el mapeo por si
HGINet algún día envía zonas de verdad; ahí se reintroduce la UI.

### Zonas comerciales = vendedor (Gerencia → Clientes por zona)
No confundir con las zonas de entrega de arriba. `NombreZonaTercero` viene
"GENERAL" en todas las líneas, así que el cliente definió **zona = vendedor**:
Zona 1..6 según `lib/hgi/zonas.ts` (match por primer nombre + apellido,
normalizado). La UI muestra **sólo "Zona N"**, nunca el nombre del vendedor.
Vendedor sin match (hoy el comodín `GENERAL`) → "Sin zona" + `console.warn` una
vez por nombre; nunca lanza.

- La zona sale del vendedor de **cada línea**: un cliente atendido por dos
  vendedores aparece en las dos zonas, y Σ zonas = venta neta del mes.
- `/api/gerencia` antepone el consolidado **"Todas las zonas"** (clientes unidos
  por NIT) y es la selección por defecto.
- Las filas de `hgi_ventas_mensual` construidas antes agrupan por **ciudad**.
  `esPorZonaVendedor` las trata como mes sin dato hasta reconstruirlas con
  `scripts/rebuild-meses.ts` (que ahora salta sólo los meses ya por vendedor).

### Tipografía
- **Space Grotesk** → títulos y cifras: `font-display`. `font-serif` también
  apunta a Space Grotesk, así los headings de las vistas existentes la heredan
  (Fraunces se retiró).
- **Inter** (sans) → body, datos, tablas (default en `<body>`)
- Ambas vía `next/font/google` en `app/layout.tsx` (vars `--font-display` / `--font-sans`)
- Cifras en KPIs y columnas numéricas: clase `.tabular` (tabular-nums), definida en `globals.css`

### Primitivos
`components/ui/index.tsx`: `PageHeader`, `SectionTitle`, `Card`, `KpiCard`,
`Badge` (prop `tone`: neutral/accent/warn/danger), `FilterButton`, `Button`,
`Th`, `EmptyState`. Úsalos en vez de re-estilar a mano.

### Dinero
`lib/format.ts` es el único punto de verdad. `formatPrice` para tablas y celdas
(valor completo). Para KPI cards usa `kpiMoney(v)` y espárcelo en la card:
`<KpiCard label="Total abierto" {...kpiMoney(total)} />` — a partir de mil
millones el valor no cabe y se compacta a millones (`$ 15.357 M`), dejando el
completo en el `title`. Por debajo del umbral devuelve el valor completo y no
pone tooltip.

Nota: Tailwind purga clases construidas por interpolación — usa mapas de clases
literales (ver `ALIGN` en `components/ui/index.tsx`), nunca `` `text-${align}` ``.

## URLs
- Producción: https://pet-jagro.vercel.app
- Repo: https://github.com/juanandres8000/pet_jagro

## Notas
- **Política: sólo data real de HGINet, cero mock visible.** Picking, Inventario,
  Catálogo, Clientes y Cartera leen de HGINet con caché read-through en Supabase.
- **Cero mock visible: cumplido.** `lib/mockData.ts` ya no alimenta nada que se
  renderice. Sus últimos consumidores son `app/api/chat/route.ts` y
  `lib/ai-functions.ts`, y por eso el Chat AI está oculto (ver "Chat AI").
  Cuando el chat migre a HGINet, `mockData.ts` queda sin consumidores y se puede
  borrar — junto con `DeliveryZone` / `customer.zone` / `Messenger.assignedZone`.
- Feedback sí usa BD real (Supabase PostgreSQL)
- System prompt está en `app/api/chat/route.ts`
- AI SDK v5 requiere `@ai-sdk/react` separado para hooks de React
- La tabla `chat_feedback` se crea automáticamente si no existe

## Pendientes Futuro
- Base de datos real para pedidos/productos (Supabase)
- Autenticación usuarios
- Socket.io tiempo real
- CRUD desde chat
- App móvil mensajeros
