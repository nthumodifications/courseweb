import { useMemo, useState } from "react";
import Snowfall from "react-snowfall";

/** Each falling item picks one of these at random. */
const SYMBOLS = ["❄️", "🎄", "🎁"];

/** Source resolution; react-snowfall scales each item down to its radius. */
const IMAGE_SIZE = 64;

const renderSymbol = (symbol: string): HTMLCanvasElement | null => {
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_SIZE;
  canvas.height = IMAGE_SIZE;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.font = `${IMAGE_SIZE * 0.8}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(symbol, IMAGE_SIZE / 2, IMAGE_SIZE / 2);
  return canvas;
};

/**
 * Snowflakes, Christmas trees and presents drifting down over the page.
 * Loaded on its own chunk, only while the season is on.
 */
const ChristmasSnowfall = () => {
  const images = useMemo(
    () =>
      SYMBOLS.map(renderSymbol).filter(
        (image): image is HTMLCanvasElement => image !== null,
      ),
    [],
  );
  // Fewer items on a phone-sized screen keep it light and out of the way.
  const [snowflakeCount] = useState(() => (window.innerWidth < 768 ? 18 : 36));

  if (images.length === 0) return null;

  return (
    <div aria-hidden="true" className="print:hidden">
      <Snowfall
        images={images}
        snowflakeCount={snowflakeCount}
        radius={[14, 26]}
        speed={[0.5, 1.5]}
        wind={[-0.5, 1]}
        rotationSpeed={[-1, 1]}
        opacity={[0.7, 1]}
        style={{
          position: "fixed",
          width: "100vw",
          height: "100vh",
          // Over the page, under dialogs and their overlays (z-50).
          zIndex: 40,
        }}
      />
    </div>
  );
};

export default ChristmasSnowfall;
