-- Lote y vencimiento de la existencia (docs/ROTACION.md). Tabla NUEVA; no altera ninguna.
--
--  rot_lote  Existencia por bodega, producto y lote, de la MISMA llamada
--            (Inventario/ObtenerInventario) y la MISMA foto que rot_saldo:
--            Σ cantidad por (bodega, producto) = rot_saldo.cantidad, y tomado_en
--            es idéntico. Se reemplaza entera en cada toma, en la misma transacción.
--
--  sin_lote  Lote '0' (o vacío) de HGI: no es un lote real. Sus fechas de
--            vencimiento son de relleno (2019–2022), así que se guarda con
--            vencimiento NULL y nunca cuenta como vencido.
--
-- Idempotente. DDL por sesión (5432), no por el pooler.

CREATE TABLE IF NOT EXISTS rot_lote (
  bodega          TEXT          NOT NULL,
  codigo_producto TEXT          NOT NULL,
  lote            TEXT          NOT NULL,
  cantidad        NUMERIC(14,2) NOT NULL DEFAULT 0,
  costo_unitario  NUMERIC(18,2) NOT NULL DEFAULT 0,
  vencimiento     DATE,
  sin_lote        BOOLEAN       NOT NULL DEFAULT FALSE,
  tomado_en       TIMESTAMPTZ   NOT NULL,
  PRIMARY KEY (bodega, codigo_producto, lote)
);
CREATE INDEX IF NOT EXISTS rot_lote_vencimiento_idx ON rot_lote (vencimiento) WHERE NOT sin_lote;

-- RLS sin policies, como el resto de public (migrations/010_rls_public.sql).
ALTER TABLE public.rot_lote ENABLE ROW LEVEL SECURITY;
