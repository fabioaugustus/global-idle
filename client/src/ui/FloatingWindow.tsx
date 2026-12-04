import React, { useEffect, useRef, useState } from "react";
import { nextWindowZ, useWindowPosition } from "./windowState";

interface Props {
  title: string;
  width?: number;
  initialX?: number;
  initialY?: number;
  windowId?: string;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Non-blocking draggable OTClient-style UIWindow.
 * Never darkens or locks the game viewport: you can keep walking and playing while it's open.
 * Position and z-order are remembered per window id.
 */
export const FloatingWindow: React.FC<Props> = ({
  title,
  width = 380,
  initialX,
  initialY,
  windowId,
  onClose,
  children,
}) => {
  const safeWidth = Math.max(220, Math.min(width, window.innerWidth - 16));
  const [pos, setPos] = useWindowPosition(
    windowId,
    initialX ?? Math.max(40, Math.round((window.innerWidth - safeWidth - 210) / 2)),
    initialY ?? Math.max(54, Math.round(window.innerHeight * 0.14))
  );
  const [zIndex, setZIndex] = useState<number>(() => nextWindowZ());
  const dragRef = useRef<{ ox: number; oy: number } | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const bringToFront = () => setZIndex(nextWindowZ());

  const startDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).tagName === "BUTTON") return;
    e.preventDefault();
    bringToFront();
    dragRef.current = { ox: e.clientX - pos.x, oy: e.clientY - pos.y };

    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setPos({ x: ev.clientX - dragRef.current.ox, y: ev.clientY - dragRef.current.oy });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      cleanupRef.current = null;
    };
    cleanupRef.current = onUp;
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  return (
    <div
      data-window-id={windowId}
      onMouseDown={bringToFront}
      style={{
        position: "fixed",
        left: pos.x,
        top: pos.y,
        width: safeWidth,
        zIndex,
        pointerEvents: "auto",
        background: `url("/assets/burnblade-ui/- Window & Containers/c_full_header.png") center top / 100% 100% no-repeat`,
        filter: "drop-shadow(0 14px 32px rgba(0,0,0,0.92))",
      }}
    >
      <div
        className="bb-drawer-header"
        style={{ cursor: "move", userSelect: "none" }}
        onMouseDown={startDrag}
      >
        <span>{title}</span>
        <button className="bb-close-x" title="Fechar" onClick={onClose} />
      </div>
      <div className="bb-drawer-body" style={{ maxHeight: "72vh", overflowY: "auto" }}>
        {children}
      </div>
    </div>
  );
};
