"use client";

import { RefreshCw } from "lucide-react";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { requestScan } from "./actions";

export function ScanNow({ requested }: { requested: boolean }) {
  const [saving, start] = useTransition();
  const waiting = requested || saving;
  return (
    <Button type="button" variant="outline" disabled={waiting} onClick={() => start(() => void requestScan())} className="min-h-11 md:min-h-9">
      {!waiting && <RefreshCw aria-hidden />}
      {waiting ? "Requested…" : "Scan now"}
    </Button>
  );
}
