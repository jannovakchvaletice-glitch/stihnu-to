import type { Config } from "@netlify/functions";
import { auth, deleteMe } from "../../lib/core.mts";
import { store, json, handle } from "../../lib/http.mts";

// GET /api/me – ověření účtu; DELETE /api/me – smazání účtu i všech doběhů ze žebříčku
export default async (req: Request) => handle(async () => {
  const s = store();
  const user = await auth(s, req.headers.get("authorization"));
  if (req.method === "DELETE") { await deleteMe(s, user); return json({ deleted: true }) }
  return json({ uid: user.uid, nick: user.nick });
});

export const config: Config = { path: "/api/me", method: ["GET", "DELETE"] };
