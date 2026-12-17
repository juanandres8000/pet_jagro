import { createClient as createSupabase } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { verificarPase } from '@/lib/auth/pase';

/**
 * Quiénes pueden entrar desde admin.jumplight.co. La lista es obligatoria: generateLink CREA la cuenta
 * si el correo no existe, así que nunca debe recibir un correo que no esté aquí. Va en PANEL_CORREOS
 * (separados por coma) y no en el código porque este repo es público. Sin la variable, nadie entra por aquí.
 */
function delPanel(email: string): boolean {
  return (process.env.PANEL_CORREOS ?? '').split(',').some((c) => c.trim().toLowerCase() === email);
}

/**
 * Entrada automática desde el panel de JumpLight: recibe un pase firmado (60 s) y abre la sesión de
 * Supabase de esa persona. El enlace se genera y se consume aquí mismo: no se envía ningún correo.
 * Necesita SUPABASE_SERVICE_ROLE_KEY y PANEL_CORREOS (solo servidor). Pase inválido o sin configurar → /login de siempre.
 */
export async function POST(request: Request) {
  const ir = (a: string) => new Response(null, { status: 303, headers: { Location: a } });
  const form = await request.formData().catch(() => null);
  const email = await verificarPase(form?.get('pase'), 'jagro');
  const servicio = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!email || !delPanel(email)) return ir('/login');
  if (!servicio) {
    console.error('[panel] falta SUPABASE_SERVICE_ROLE_KEY');
    return ir('/login');
  }

  const admin = createSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL!, servicio, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (error || !data.properties) {
    console.error('[panel] generateLink:', error?.message);
    return ir('/login');
  }

  const supabase = await createClient();
  const { error: errorSesion } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: data.properties.hashed_token });
  if (errorSesion) {
    console.error('[panel] verifyOtp:', errorSesion.message);
    return ir('/login');
  }
  return ir('/');
}
