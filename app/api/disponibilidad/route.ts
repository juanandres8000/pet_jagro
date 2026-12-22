import { NextResponse } from 'next/server';
import { aCsv, validarParametros } from '@/lib/hgi/disponibilidad/armar';
import { armarInformeDisp } from '@/lib/hgi/disponibilidad/leer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Sólo lee de Supabase (rot_saldo, rot_lote, rot_producto y el snapshot `catalog`).
export const maxDuration = 30;

/**
 * Disponibilidad por canal (docs/DISPONIBILIDAD.md): lo que Jotagro puede ofrecer a
 * las tiendas de Kanu y Tierragro.
 *
 *   GET /api/disponibilidad?bodegas=01,02|todas&lista=1..8[&todos=1][&formato=csv]
 *
 * Por producto: unidades disponibles (saldo de las bodegas elegidas menos vencidas,
 * negativo → 0 y marcado), precio de la lista elegida, código de barras y vencimiento
 * más cercano. Sin parámetros: reglas de Jotagro (bodega 01 y Precio 2).
 * `formato=csv` descarga el mismo listado. Sesión obligatoria (middleware.ts).
 */
export async function GET(req: Request) {
  const v = validarParametros(new URL(req.url));
  if (!v.ok) return NextResponse.json({ ok: false, mensaje: v.mensaje }, { status: 400 });
  try {
    const inf = await armarInformeDisp(v.p);
    if (v.p.formato === 'csv') {
      const fecha = inf.hoy;
      return new NextResponse(aCsv(inf.filas, inf.lista), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="disponibilidad-jotagro-${fecha}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }
    return NextResponse.json({ ok: true, ...inf });
  } catch (err) {
    console.error('[api/disponibilidad]', (err as Error).message);
    return NextResponse.json({ ok: false, mensaje: 'No se pudo leer la disponibilidad' }, { status: 500 });
  }
}
