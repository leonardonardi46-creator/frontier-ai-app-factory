"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PointerEvent, MouseEvent } from "react";
import Link from "next/link";
import { Lock, LockOpen, Sparkles } from "lucide-react";

// v2 intentionally starts at the original bottom-right location instead of
// inheriting any stale coordinates saved by the earlier drag implementation.
const POSITION_KEY = "frontier-copilot-button-position-v2";
type Position = { x: number; y: number };

function clampPosition(position: Position, width: number, height: number, element: HTMLDivElement | null): Position {
  const elementWidth = element?.offsetWidth ?? 132;
  const elementHeight = element?.offsetHeight ?? 40;
  return {
    x: Math.max(8, Math.min(position.x, width - elementWidth - 8)),
    y: Math.max(8, Math.min(position.y, height - elementHeight - 8)),
  };
}

export function CopilotVisibility() {
  const [available, setAvailable] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const [locked, setLocked] = useState(false);
  const elementRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef<Position | null>(null);
  const lockedRef = useRef(false);
  const drag = useRef<{
    pointerId: number;
    grabX: number;
    grabY: number;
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
      // Ignore corrupt local preferences; the original bottom-right placement remains.
    }
  }, []);

  useEffect(() => {
    const onResize = () => {
      const current = positionRef.current;
      if (!current || !elementRef.current) return;
      const next = clampPosition(current, window.innerWidth, window.innerHeight, elementRef.current);
      positionRef.current = next;
      setPosition(next);
      const element = elementRef.current;
      element.style.left = `${next.x}px`;
      element.style.top = `${next.y}px`;
      element.style.right = "auto";
      element.style.bottom = "auto";
      element.style.transform = "none";
      try {
        localStorage.setItem(POSITION_KEY, JSON.stringify({ position: next, locked: lockedRef.current }));
      } catch {}
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  function save(nextPosition: Position | null, nextLocked: boolean) {
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify({ position: nextPosition, locked: nextLocked }));
    } catch {
      // Dragging still works when local storage is unavailable.
    }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    // A previous drag may not generate a click in every mobile browser.
    // Clear stale click suppression when a genuinely new gesture begins.
    suppressClick.current = false;
    if (lockedRef.current || event.button !== 0 || (event.target as HTMLElement).closest("[data-copilot-lock]")) return;
    const rect = event.currentTarget.getBoundingClientRect();
    event.preventDefault();
    event.currentTarget.style.position = "fixed";
    event.currentTarget.style.zIndex = "10000";
    event.currentTarget.style.left = `${rect.left}px`;
    event.currentTarget.style.top = `${rect.top}px`;
    event.currentTarget.style.right = "auto";
    event.currentTarget.style.bottom = "auto";
    event.currentTarget.style.transform = "none";
    drag.current = {
      pointerId: event.pointerId,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture may be unavailable in an embedded browser.
    }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.preventDefault();
    const next = clampPosition(
      { x: event.clientX - current.grabX, y: event.clientY - current.grabY },
      window.innerWidth,
      window.innerHeight,
      event.currentTarget,
    );
    if (Math.abs(next.x - current.originX) + Math.abs(next.y - current.originY) > 1) {
      current.moved = true;
    }
    if (!current.moved) return;

    // Apply the exact pointer-derived position immediately; no React render,
    // stale closure, or accumulated transform is involved during the gesture.
    positionRef.current = next;
    event.currentTarget.style.position = "fixed";
    event.currentTarget.style.zIndex = "10000";
    event.currentTarget.style.left = `${next.x}px`;
    event.currentTarget.style.top = `${next.y}px`;
    event.currentTarget.style.right = "auto";
    event.currentTarget.style.bottom = "auto";
    event.currentTarget.style.transform = "translate3d(0,0,0)";
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.moved) {
      suppressClick.current = true;
      const element = event.currentTarget;
      const rect = element.getBoundingClientRect();
      const finalPosition = clampPosition(
        { x: rect.left, y: rect.top },
        window.innerWidth,
        window.innerHeight,
        element,
      );
      positionRef.current = finalPosition;
      element.style.position = "fixed";
      element.style.zIndex = "10000";
      element.style.left = `${finalPosition.x}px`;
      element.style.top = `${finalPosition.y}px`;
      element.style.right = "auto";
      element.style.bottom = "auto";
      element.style.transform = "none";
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

  if (!available || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={elementRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      style={{
        position: "fixed",
        zIndex: 10000,
        ...(position ? { left: position.x, top: position.y, right: "auto", bottom: "auto" } : {}),
        touchAction: "none",
        userSelect: "none",
        WebkitUserSelect: "none",
        WebkitTapHighlightColor: "transparent",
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
    </div>,
    document.body,
  );
}
