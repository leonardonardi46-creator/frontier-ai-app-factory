"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
export function CopilotVisibility() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    const syncAuthentication = () => {
      fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" })
        .then((response) => { if (active) setAvailable(response.ok); })
        .catch(() => { if (active) setAvailable(false); });
    };
    syncAuthentication();
    window.addEventListener("frontier:auth-changed", syncAuthentication);
    return () => {
      active = false;
      window.removeEventListener("frontier:auth-changed", syncAuthentication);
    };
  }, []);
  if (!available) return null;
  return <Link href="/copilot" aria-label="Apri FRONTIER Copilot" className="fixed bottom-5 right-5 z-40 flex min-h-12 items-center gap-2 rounded-full border border-[#9d8bff]/45 bg-gradient-to-r from-[#4f46e5] to-[#7c3aed] px-4 text-sm font-bold text-white shadow-[0_10px_28px_rgba(0,0,0,.38)] transition hover:-translate-y-0.5 hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a78bfa]"><Sparkles size={17} aria-hidden="true" />Copilot</Link>;
}