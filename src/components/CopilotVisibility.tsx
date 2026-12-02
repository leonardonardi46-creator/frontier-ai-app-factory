"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent, MouseEvent } from "react";
import Link from "next/link";
import { Lock, LockOpen, Move, Sparkles } from "lucide-react";

const POSITION_KEY = "frontier-copilot-button-position-v1";
type Position = { x: number; y: number };

export function CopilotVisibility() {
  const [available, setAvailable] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const [locked, setLocked] = useState(false);
  const drag = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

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

  useEffect(() => {
    try {
      const saved = localStorage.getItem(POSITION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { position?: Position; locked?: boolean };
        if (parsed.position && Number.isFinite(parsed.position.x) && Number.isFinite(parsed.position.y)) {
          setPosition({
            x: Math.max(8, Math.min(parsed.position.x, window.innerWidth - 150)),
            y: Math.max(8, Math.min(parsed.position.y, window.innerHeight - 60)),
          });
        }
        setLocked(parsed.locked === true);
      }
    } catch { /* Ignore invalid local preferences and use the default position. */ }
  }, []);

  function save(nextPosition: Position | null, nextLocked: boolean) {
    try { localStorage.setItem(POSITION_KEY, JSON.stringify({ position: nextPosition, locked: nextLocked })); }
    catch { /* The control remains usable if storage is unavailable. */ }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (locked || event.button !== 0 || (event.target as HTMLElement).closest("a, [data-copilot-lock]")) return;
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (Math.abs(dx) + Math.abs(dy) > 4) current.moved = true;
    if (!current.moved) return;
    const x = Math.max(8, Math.min(current.originX + dx, window.innerWidth - 150));
    const y = Math.max(8, Math.min(current.originY + dy, window.innerHeight - 60));
    setPosition({ x, y });
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.moved) {
      suppressClick.current = true;
      save(position, locked);
      window.setTimeout(() => { suppressClick.current = false; }, 0);
    }
    drag.current = null;
  }

  function toggleLock(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    const next = !locked;
    setLocked(next);
    save(position, next);
  }

  if (!available) return null;
  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={position ? { left: position.x, top: position.y, right: "auto", bottom: "auto", touchAction: "none" } : { touchAction: "none" }}
      className={`fixed ${position ? "" : "bottom-5 right-5"} z-40 flex min-h-12 items-center gap-2 rounded-full border border-[#9d8bff]/45 bg-gradient-to-r from-[#4f46e5] to-[#7c3aed] px-4 text-sm font-bold text-white shadow-[0_10px_28px_rgba(0,0,0,.38)] ${locked ? "cursor-default" : "cursor-grab active:cursor-grabbing"}`}
    >
      <Link
        href="/copilot"
        aria-label="Apri FRONTIER Copilot"
        onClick={(event) => { if (suppressClick.current) event.preventDefault(); }}
        className="flex min-h-12 items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a78bfa]"
      >
        <Sparkles size={17} aria-hidden="true" />
        <span>Copilot</span>
      </Link>
      <button
        type="button"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={toggleLock}
        aria-label={locked ? "Sblocca il pulsante Copilot per spostarlo" : "Blocca la posizione del pulsante Copilot"}
        aria-pressed={locked}
        title={locked ? "Sblocca posizione" : "Blocca posizione"}
        className="grid h-8 w-8 place-items-center rounded-full text-white/90 transition hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {locked ? <Lock size={15} /> : <LockOpen size={15} />}
      </button>
    </div>
  );
}
