"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
export function CopilotVisibility() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/auth/me").then((response) => { if (active) setAvailable(response.ok); }).catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, []);
  if (!available) return null;
  return <Link href="/copilot" aria-label="Apri FRONTIER Copilot" className="fixed bottom-5 right-5 z-40 flex min-h-12 items-center gap-2 rounded-full border border-[#d7f7b7]/20 bg-[#b9f27c] px-4 text-sm font-bold text-[#172016] shadow-[0_12px_36px_rgba(0,0,0,.22)] transition hover:-translate-y-0.5 hover:bg-[#cdf99a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b9f27c]"><Sparkles size={17} aria-hidden="true" />Copilot</Link>;
}