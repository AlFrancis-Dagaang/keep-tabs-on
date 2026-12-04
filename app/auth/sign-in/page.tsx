"use client";

import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export default function SignInPage() {
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-xl border bg-surface p-8 text-center">
        <Image src="/icon-192.png" alt="" width={64} height={64} priority className="mx-auto mb-5 rounded-xl" />
        <h1 className="font-serif text-2xl">Keep tabs on</h1>
        <p className="mt-2 mb-6 text-muted-foreground">Track your money across every account.</p>
        <Button
          size="lg"
          className="h-12 w-full"
          disabled={state === "pending"}
          onClick={async () => {
            setState("pending");
            try {
              const { error } = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
              if (error) setState("failed"); // on success the browser is already leaving for Google
            } catch {
              setState("failed");
            }
          }}
        >
          {state === "pending" ? "Redirecting…" : "Continue with Google"}
        </Button>
        {state === "failed" && <p role="alert" className="mt-3 text-sm text-destructive">Couldn&apos;t reach Google. Try again.</p>}
      </div>
    </main>
  );
}
