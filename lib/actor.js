import { cookies } from "next/headers";
import { readSession } from "./auth.js";
import { peekState } from "./state.js";

export async function actor() {
  const jar = await cookies();
  const session = readSession(jar.get("nd_session")?.value || "");
  if (!session) return null;
  const state = await peekState();
  return state.users.find((row) => row.id === session.uid && row.active) || null;
}
