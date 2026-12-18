import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { safeNextPath } from "@/lib/server/safe-next";
import { getCurrentUser } from "@/lib/server/session";
import { LoginForm } from "./_components/login-form";
import { RegisterForm } from "./_components/register-form";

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

  return (
    <AuthShell
      title="Masuk atau daftar"
      description="Akun dipakai untuk memilih dan membuka loker."
    >
      {qrExpired ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>
            QR sudah kedaluwarsa. Pindai ulang QR di kiosk.
          </AlertDescription>
        </Alert>
      ) : null}
      <Tabs defaultValue="login" className="gap-4">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="login">Masuk</TabsTrigger>
          <TabsTrigger value="register">Daftar</TabsTrigger>
        </TabsList>
        <TabsContent value="login">
          <LoginForm next={next} />
        </TabsContent>
        <TabsContent value="register">
          <RegisterForm next={next} />
        </TabsContent>
      </Tabs>
    </AuthShell>
  );
}
