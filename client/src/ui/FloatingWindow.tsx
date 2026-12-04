import React, { useRef, useState } from "react";

let topZCounter = 80;

interface Props {
  title: string;
  width?: number;
  initialX?: number;
  initialY?: number;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Non-blocking draggable OTClient-style UIWindow.
 * Never darkens or locks the game viewport — you can keep walking and playing while it's open!
 */
export const FloatingWindow: React.FC<Props> = ({
  title,
  width = 380,
  initialX,
  initialY,
  onClose,
  children,
}) => {
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: initialX ?? Math.max(40, Math.round((window.innerWidth - width - 210) / 2)),
    y: initialY ?? Math.max(54, Math.round(window.innerHeight * 0.14)),
  }));
  const [zIndex, setZIndex] = useState<number>(() => ++topZCounter);
  const dragRef = useRef<{ ox: number; oy: number } | null>(null);

  const bringToFront = () => setZIndex(++topZCounter);

  const startDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).tagName === "BUTTON") return;
    e.preventDefault();
    bringToFront();
    dragRef.current = { ox: e.clientX - pos.x, oy: e.clientY - pos.y };

    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      const nx = Math.max(4, Math.min(window.innerWidth - 120, ev.clientX - dragRef.current.ox));
      const ny = Math.max(36, Math.min(window.innerHeight - 60, ev.clientY - dragRef.current.oy));
      setPos({ x: nx, y: ny });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div
      onMouseDown={bringToFront}
      style={{
        position: "fixed",
        left: pos.x,
        top: pos.y,
        width,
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
