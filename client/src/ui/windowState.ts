import { useCallback, useState } from "react";

const STORAGE_KEY = "tibia_idle_window_positions_v2";

export interface WindowPosition {
  x: number;
  y: number;
}

type PositionMap = Record<string, WindowPosition>;

let topZ = 80;

export function nextWindowZ(): number {
  return ++topZ;
}

function clamp(pos: WindowPosition): WindowPosition {
  const maxX = Math.max(8, window.innerWidth - 120);
  const maxY = Math.max(36, window.innerHeight - 60);
  return {
    x: Math.max(4, Math.min(maxX, pos.x)),
    y: Math.max(36, Math.min(maxY, pos.y)),
  };
}

function loadPositions(): PositionMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function savePosition(id: string, pos: WindowPosition) {
  try {
    const all = loadPositions();
    all[id] = pos;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {}
}

/**
 * Keeps a draggable window in the same place between opens and page reloads.
 * The initial position is only used the first time a window id is seen.
 */
export function useWindowPosition(
  id: string | undefined,
  initialX: number,
  initialY: number
): [WindowPosition, (next: WindowPosition) => void] {
  const [pos, setPosState] = useState<WindowPosition>(() => {
    if (id) {
      const saved = loadPositions()[id];
      if (saved) return clamp(saved);
    }
    return clamp({ x: initialX, y: initialY });
  });

  const setPos = useCallback(
    (next: WindowPosition) => {
      const clamped = clamp(next);
      setPosState(clamped);
      if (id) savePosition(id, clamped);
    },
    [id]
  );

  return [pos, setPos];
}
