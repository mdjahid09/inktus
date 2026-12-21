import { redirect } from "next/navigation";

export default function ActivityRedirectPage() {
  redirect("/portfolio?tab=activity");
}
