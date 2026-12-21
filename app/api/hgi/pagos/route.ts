import { hgiGet, hgiPost } from '@/lib/hgi/client';
import { pasarelaGet, pasarelaPost, type DepsPasarela } from '@/lib/hgi/pasarelaPagos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const deps = (): DepsPasarela => ({
  env: process.env,
  get: (r, m, p) => hgiGet(r, m, p, { timeoutMs: 30_000 }),
  post: (r, m, c) => hgiPost(r, m, c, { timeoutMs: 45_000 }),
});

/** Solo la llama el Conciliador, servidor a servidor, con su secreto. Ver lib/hgi/pasarelaPagos.ts. */
export const GET = (req: Request) => pasarelaGet(req, deps());
export const POST = (req: Request) => pasarelaPost(req, deps());
