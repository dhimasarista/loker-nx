import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/server/safe-next";
import { getCurrentUser } from "@/lib/server/session";
import { LoginPanel } from "./_components/login-panel";

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const next = safeNextPath(first(params.next));
  const qrExpired = first(params.qr) === "expired";

  if (await getCurrentUser()) {
    redirect(qrExpired ? "/app/dashboard?qr=expired" : next);
  }

  return <LoginPanel next={next} qrExpired={qrExpired} />;
}
