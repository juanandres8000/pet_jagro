import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import {
  COOKIE_ACCESO,
  DURACION_ACCESO_S,
  accesoVigente,
  claveConciliador,
  claveValida,
  firmaAcceso,
} from '@/lib/conciliador/acceso';
import { urlZona } from '@/lib/conciliador/zona.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Candado temporal de la pestaña «Conciliador» (lib/conciliador/acceso.ts).
 *
 *   GET    → { ok, abierto, zona }  ¿este usuario ya puso la clave? ¿ya está desplegada la zona?
 *   POST   { clave } → { ok, abierto }   abre (cookie httpOnly 12 h)
 *   DELETE → { ok, abierto: false }      vuelve a cerrar
 *
 * El middleware ya exige sesión; aquí se vuelve a leer el usuario para firmar.
 */

async function usuarioId(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export async function GET() {
  const id = await usuarioId();
  if (!id) return NextResponse.json({ ok: false, mensaje: 'Sin sesión' }, { status: 401 });
  const abierto = accesoVigente((await cookies()).get(COOKIE_ACCESO)?.value, id, claveConciliador());
  return NextResponse.json({ ok: true, abierto, zona: urlZona() !== null });
}

export async function POST(req: Request) {
  const id = await usuarioId();
  if (!id) return NextResponse.json({ ok: false, mensaje: 'Sin sesión' }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { clave?: unknown } | null;
  const clave = claveConciliador();
  if (!claveValida(body?.clave, clave)) {
    // Frena el tanteo de claves de 4 dígitos.
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ ok: false, abierto: false, mensaje: 'Clave incorrecta' }, { status: 403 });
  }

  const res = NextResponse.json({ ok: true, abierto: true });
  res.cookies.set(COOKIE_ACCESO, firmaAcceso(id, clave), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: DURACION_ACCESO_S,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, abierto: false });
  res.cookies.set(COOKIE_ACCESO, '', { httpOnly: true, path: '/', maxAge: 0 });
  return res;
}
