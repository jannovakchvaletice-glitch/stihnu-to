import type { Config } from "@netlify/functions";
import { register, ApiError } from "../../lib/core.mts";
import { store, json, handle } from "../../lib/http.mts";

// POST /api/register {nick} → { uid, nick, token }  – účet vzniká v telefonu, jen s přezdívkou
export default async (req: Request) => handle(async () => {
  let body: any; try { body = await req.json() } catch { throw new ApiError(400, "Neplatný požadavek.") }
  return json(await register(store(), body?.nick), 201);
});

export const config: Config = {
  path: "/api/register",
  method: "POST",
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
