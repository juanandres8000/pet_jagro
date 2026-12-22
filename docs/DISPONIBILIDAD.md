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

## Reglas (Jotagro, Mariana, 22-dic-2026) — son los defaults
- **Precio 2** para todos los canales (Kanu, Tierragro, Shopify). En HGI sólo existen
  las listas 1 y 2 (3–8 vacías), así que la vista ofrece sólo esas dos.
- **Sólo la bodega 01** es vendible. La 0 (temporal remisiones) y la 03 (insumos) no.
- **Negativo en la 01 = no hay**, aunque otra bodega tenga: disponibles = max(0, saldo de
  la 01 − vencidas), sin compensar con otras bodegas. Al publicar la regla salieron 55
  productos que antes otra bodega compensaba (34 de la familia 033…, insumos).
- **Lo vencido no cuenta**: las unidades de lotes con vencimiento < hoy (Colombia) se
  restan, con tope en el saldo. Un lote que vence hoy aún no está vencido.
- **Códigos de sistema fuera**: 999999980/981 («PRODUCTO IVA 19/5», `CODIGOS_NO_VENDIBLES`).
- Saldo negativo: se marca por bodega y se cuenta en el KPI (`saldosNegativosBodega`),
  no se corrige aquí ni en HGI.
- **Vence** = el lote real más próximo entre los que aún no vencen. Lote `'0'` = el
  producto no maneja lote (confirmado por Jotagro), sin fecha.
- **Código de barras real** = HGINet tiene `CodigoEAN`; si no, «sin EAN en HGI».
- Sólo productos con disponibles > 0 (`&todos=1` trae todos).

Bodegas y lista siguen editables en la vista para uso interno; `?bodegas=todas` es
explícito y distinto del default (con default `['01']`, confundirlos devolvía sólo la 01).
Pendiente de Jotagro: qué productos van a cada tienda y el NIT/razón social de Kanu y Tierragro.

## API
`GET /api/disponibilidad?bodegas=01,02|todas&lista=1..8[&todos=1][&formato=csv]` (sin parámetros: bodega 01 y Precio 2)
(sesión obligatoria). `formato=csv` descarga el mismo listado: separador `;`, BOM UTF-8,
enteros sin separador de miles (abre bien en Excel es-CO).

## Tests
`tests/disponibilidad.test.ts` (`npm test`).
