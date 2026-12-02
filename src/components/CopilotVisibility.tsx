"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent, MouseEvent } from "react";
import Link from "next/link";
import { Lock, LockOpen, Sparkles } from "lucide-react";

const POSITION_KEY = "frontier-copilot-button-position-v1";
type Position = { x: number; y: number };

export function CopilotVisibility() {
  const [available, setAvailable] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const [locked, setLocked] = useState(false);
  const elementRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef<Position | null>(null);
  const lockedRef = useRef(false);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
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
      if (!saved) return;
      const parsed = JSON.parse(saved) as { position?: Position | null; locked?: boolean };
      if (parsed.position && Number.isFinite(parsed.position.x) && Number.isFinite(parsed.position.y)) {
        const next = clampPosition(parsed.position, window.innerWidth, window.innerHeight, elementRef.current);
        positionRef.current = next;
        setPosition(next);
      }
      lockedRef.current = parsed.locked === true;
      setLocked(lockedRef.current);
    } catch {
      // Ignore invalid local preferences and use the default position.
    }
  }, []);

  function clampPosition(next: Position, viewportWidth: number, viewportHeight: number, element: HTMLDivElement | null): Position {
    const width = element?.offsetWidth ?? 132;
    const height = element?.offsetHeight ?? 40;
    return {
      x: Math.max(8, Math.min(next.x, viewportWidth - width - 8)),
      y: Math.max(8, Math.min(next.y, viewportHeight - height - 8)),
    };
  }

  function save(nextPosition: Position | null, nextLocked: boolean) {
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify({ position: nextPosition, locked: nextLocked }));
    } catch {
      // The control remains usable if storage is unavailable.
    }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (lockedRef.current || event.button !== 0 || (event.target as HTMLElement).closest("[data-copilot-lock]")) return;
    const rect = event.currentTarget.getBoundingClientRect();
    event.preventDefault();
    // Normalize the default bottom/right anchor before beginning a drag.
    event.currentTarget.style.left = `${rect.left}px`;
    event.currentTarget.style.top = `${rect.top}px`;
    event.currentTarget.style.right = "auto";
    event.currentTarget.style.bottom = "auto";
    event.currentTarget.style.transform = "translate3d(0, 0, 0)";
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

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.preventDefault();
    // Use the newest coalesced touch sample when the browser provides one.
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    const sample = samples.length ? samples[samples.length - 1] : event;
    const dx = sample.clientX - current.startX;
    const dy = sample.clientY - current.startY;
    if (Math.abs(dx) + Math.abs(dy) > 1.5) current.moved = true;
    if (!current.moved) return;

    const next = clampPosition(
      { x: current.originX + dx, y: current.originY + dy },
      window.innerWidth,
      window.innerHeight,
      event.currentTarget,
    );
    positionRef.current = next;
    // Move on the compositor so the launcher tracks the finger without
    // waiting for React or repeatedly triggering layout during the gesture.
    const moveX = next.x - current.originX;
    const moveY = next.y - current.originY;
    event.currentTarget.style.transform = `translate3d(${moveX}px, ${moveY}px, 0)`;
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.moved) {
      suppressClick.current = true;
      const rect = event.currentTarget.getBoundingClientRect();
      const finalPosition = clampPosition(
        { x: rect.left, y: rect.top },
        window.innerWidth,
        window.innerHeight,
        event.currentTarget,
      );
      positionRef.current = finalPosition;
      event.currentTarget.style.left = `${finalPosition.x}px`;
      event.currentTarget.style.top = `${finalPosition.y}px`;
      event.currentTarget.style.right = "auto";
      event.currentTarget.style.bottom = "auto";
      event.currentTarget.style.transform = "none";
      setPosition(finalPosition);
      save(finalPosition, lockedRef.current);
    }
    drag.current = null;
  }

  function onClickLink(event: MouseEvent<HTMLAnchorElement>) {
    if (!suppressClick.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick.current = false;
  }

  function toggleLock(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    const next = !lockedRef.current;
    lockedRef.current = next;
    setLocked(next);
    save(positionRef.current, next);
  }

  if (!available) return null;

  return (
    <div
      ref={elementRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{
        ...(position ? { left: position.x, top: position.y, right: "auto", bottom: "auto" } : {}),
        touchAction: "none",
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
      className={`fixed ${position ? "" : "bottom-5 right-5"} z-40 inline-flex h-10 items-center gap-1 rounded-full border border-[#9d8bff]/45 bg-gradient-to-r from-[#4f46e5] to-[#7c3aed] px-3 text-sm font-bold text-white shadow-[0_10px_28px_rgba(0,0,0,.38)] ${locked ? "cursor-default" : "cursor-grab active:cursor-grabbing"}`}
    >
      <Link
        href="/copilot"
        aria-label="Apri FRONTIER Copilot"
        onClick={onClickLink}
        draggable={false}
        className="flex h-10 items-center gap-1.5 whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a78bfa]"
      >
        <Sparkles size={16} aria-hidden="true" />
        <span>Copilot</span>
      </Link>
      <button
        type="button"
        data-copilot-lock
        onPointerDown={(event) => event.stopPropagation()}
        onClick={toggleLock}
        aria-label={locked ? "Sblocca il pulsante Copilot per spostarlo" : "Blocca la posizione del pulsante Copilot"}
        aria-pressed={locked}
        title={locked ? "Sblocca posizione" : "Blocca posizione"}
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-white/90 transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {locked ? <Lock size={14} /> : <LockOpen size={14} />}
      </button>
    </div>
  );
}
