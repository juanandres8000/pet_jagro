import { NextResponse } from 'next/server';
import { armarInicio } from '@/lib/inicio/armar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Sólo lee de Supabase: nunca readThrough, así que no puede disparar HGINet.
export const maxDuration = 30;

/**
 *   GET /api/inicio → todo lo de la página Inicio (tarjetas, atención, gráficos y
 *   la frescura de la propia sección).
 */
export async function GET() {
  try {
    return NextResponse.json(await armarInicio());
  } catch (err) {
    const mensaje = (err as Error).message;
    console.error(`[inicio] falló: ${mensaje}`);
    return NextResponse.json({ ok: false, mensaje: `No se pudo armar Inicio (${mensaje}).` });
  }
}
