"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export function BackButton() {
  const router = useRouter();

  return (
    <Button variant="outline" className="h-11" onClick={() => router.back()}>
      <ArrowLeft aria-hidden />
      Halaman sebelumnya
    </Button>
  );
}
