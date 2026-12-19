"use client";

import { useState } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { LoginForm } from "./login-form";
import { RegisterForm } from "./register-form";

type Mode = "login" | "register";

const COPY: Record<
  Mode,
  { title: string; prompt: string; switchLabel: string; switchTo: Mode }
> = {
  login: {
    title: "Selamat datang kembali",
    prompt: "Belum punya akun?",
    switchLabel: "Daftar",
    switchTo: "register",
  },
  register: {
    title: "Buat akun",
    prompt: "Sudah punya akun?",
    switchLabel: "Masuk",
    switchTo: "login",
  },
};

export function LoginPanel({
  next,
  qrExpired,
}: {
  next: string;
  qrExpired: boolean;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const copy = COPY[mode];

  return (
    <AuthShell
      title={copy.title}
      description={
        <>
          {copy.prompt}{" "}
          <button
            type="button"
            onClick={() => setMode(copy.switchTo)}
            className="inline-flex min-h-11 items-center rounded-md px-1 font-medium text-hero-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-hero-foreground"
          >
            {copy.switchLabel}
          </button>
        </>
      }
    >
      {qrExpired ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>
            QR sudah kedaluwarsa. Pindai ulang QR di kiosk.
          </AlertDescription>
        </Alert>
      ) : null}
      {mode === "login" ? (
        <LoginForm next={next} />
      ) : (
        <RegisterForm next={next} />
      )}
    </AuthShell>
  );
}
