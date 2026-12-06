import { getStore } from "@netlify/blobs";
import { ApiError, type Store } from "./core.mts";

// Jedno sdílené úložiště žebříčku (silná konzistence, ať se nový doběh hned projeví)
export const store = (): Store => getStore({ name: "zebricek", consistency: "strong" }) as unknown as Store;

export const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try { return await fn() }
  catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Chyba serveru." }, 500);
  }
}
