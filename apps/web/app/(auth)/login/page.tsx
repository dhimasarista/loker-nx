import { AuthShell } from "@/components/auth/auth-shell";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LoginForm } from "./_components/login-form";
import { RegisterForm } from "./_components/register-form";

export default function LoginPage() {
  return (
    <AuthShell
      title="Loker"
      description="Masuk atau daftar untuk memakai loker"
    >
      <Tabs defaultValue="login" className="gap-4">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="login">Masuk</TabsTrigger>
          <TabsTrigger value="register">Daftar</TabsTrigger>
        </TabsList>
        <TabsContent value="login">
          <LoginForm />
        </TabsContent>
        <TabsContent value="register">
          <RegisterForm />
        </TabsContent>
      </Tabs>
    </AuthShell>
  );
}
