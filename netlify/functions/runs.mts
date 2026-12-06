import type { Config } from "@netlify/functions";
import { auth, addRuns, ApiError } from "../../lib/core.mts";
import { store, json, handle } from "../../lib/http.mts";

// POST /api/runs  [doběh, …]  (Authorization: Bearer uid:token) – body i rychlost přepočítá server
export default async (req: Request) => handle(async () => {
  const s = store();
  const user = await auth(s, req.headers.get("authorization"));
  let body: any; try { body = await req.json() } catch { throw new ApiError(400, "Neplatný požadavek.") }
  return json(await addRuns(s, user, Array.isArray(body) ? body : [body]));
});

export const config: Config = {
  path: "/api/runs",
  method: "POST",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
