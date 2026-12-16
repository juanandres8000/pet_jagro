# Disponibilidad para tiendas (Kanu y Tierragro)

Menú **Inventario → Disponibilidad para tiendas** (`/disponibilidad`). Pedido de dic-2026:
una lista de lo que Jotagro puede ofrecer a las tiendas de Kanu y Tierragro (producto,
unidades disponibles, precio, vencimiento más cercano, código de barras), usable como
link o archivo antes de cualquier integración de sistemas.

## Fuentes (todo ya está en Supabase; no hay llamadas nuevas a HGINet)
| Dato | De dónde |
|---|---|
| Existencia por bodega | `rot_saldo` (foto del cron de rotación) |
| Vencimiento | `rot_lote` (la misma foto, por lote) |
| Precio y código de barras | snapshot `catalog` de `hgi_snapshot` (Productos/Obtener) |
| Nombre y proveedor | `rot_producto`, con el catálogo de respaldo |

El endpoint **sólo lee**: no reconstruye el catálogo aunque esté vencido (usa el
snapshot que haya y muestra su fecha).

## Reglas
- **Disponibles** = `max(0, Σ saldo de las bodegas vendibles)`. Se suma por empresa y
  luego se recorta a 0, no por bodega: un traslado a medias (−811 en la 01, +3.000 en
  la 03) da 2.189, no 3.000.
- **Saldo negativo**: se marca por bodega y se cuenta en el KPI (`saldosNegativosBodega`,
  también los que no se muestran). No se corrige aquí ni en HGI.
- **Vence** = el lote real más próximo entre los que aún no vencen (con saldo > 0). Lote
  `'0'` = sin lote, sin fecha. Un lote que vence hoy no está vencido. Las unidades de
  lotes vencidos se marcan aparte y **siguen contando** en Disponibles.
- **Código de barras real** = HGINet tiene `CodigoEAN`. Si no, el catálogo usa el
  alterno o el código interno y la vista lo marca «sin EAN en HGI».
- Por defecto sólo productos con disponibles > 0 (`&todos=1` trae todos).

## Provisional hasta que Jotagro responda
- **Lista de precio** (1 a 8): `LISTA_PRECIO_DEFAULT = 1` en `lib/hgi/disponibilidad/armar.ts`.
  El catálogo guarda las 8 listas en `precios` desde esta rama; un snapshot anterior sólo
  trae la lista 1 (`price`) y la vista deshabilita las demás hasta la próxima carga.
- **Bodegas vendibles**: `BODEGAS_VENDIBLES_DEFAULT = null` (todas, incluida la 0
  «temporal remisiones»). No está claro si la 0 y la 03 deben contar.
- Qué productos vende cada tienda: aún no se filtra.

Cuando respondan, cambiar los defaults (o fijar un preset por canal) en `armar.ts`.

## API
`GET /api/disponibilidad?bodegas=01,02|todas&lista=1..8[&todos=1][&formato=csv]`
(sesión obligatoria). `formato=csv` descarga el mismo listado: separador `;`, BOM UTF-8,
enteros sin separador de miles (abre bien en Excel es-CO).

## Tests
`tests/disponibilidad.test.ts` (`npm test`).
