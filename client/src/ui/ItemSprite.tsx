import React, { useEffect, useState } from "react";
import { tibia14Assets } from "../game/Tibia14Assets";

interface Props {
  clientId?: number;
  size?: number;
  alt?: string;
}

export const ItemSprite: React.FC<Props> = ({ clientId, size = 24, alt = "" }) => {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!clientId) {
      setSrc(null);
      return;
    }
    tibia14Assets.getObjectDataURL(clientId).then((url) => {
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [clientId]);

  if (!src) return null;
  return (
    <img
      src={src}
      alt={alt}
      style={{
        width: size,
        height: size,
        imageRendering: "pixelated",
        pointerEvents: "none",
      }}
    />
  );
};
