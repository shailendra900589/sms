import { redirect } from "next/navigation";
import Shell from "../../components/Shell";
import { bootstrap } from "../../lib/actions.js";
import { actor } from "../../lib/actor.js";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }) {
  const user = await actor();
  if (!user) redirect("/login");
  return <Shell initial={await bootstrap(user)}>{children}</Shell>;
}
