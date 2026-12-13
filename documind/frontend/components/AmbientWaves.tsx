"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";

const STORAGE_KEY = "documind_waves";

// One SVG is two identical wave periods wide (2880 units). Sliding it left by
// half its width brings it back to an identical frame, so the loop is seamless
// and any paused frame is a complete, clean wave.
const CURVE =
  "M0 100 C240 40 480 40 720 100 C960 160 1200 160 1440 100 " +
  "C1680 40 1920 40 2160 100 C2400 160 2640 160 2880 100";
const FILL = CURVE + " L2880 320 L0 320 Z";

/**
 * Subtle animated waves behind the app, plus a small Start / Pause control.
 * Only `transform` is animated (compositor-only, no layout or paint per frame),
 * the layer never receives pointer events, and the choice is kept in localStorage.
 * With no saved choice, people who prefer reduced motion start with it paused.
 */
export default function AmbientWaves() {
  const [running, setRunning] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      // Storage can be unavailable (private mode); fall back to the default.
    }
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setRunning(saved ? saved === "on" : !reducedMotion);
    setReady(true);
  }, []);

  function choose(next: boolean) {
    setRunning(next);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "on" : "off");
    } catch {
      // Not persisted, but still applied for this visit.
    }
  }

  const state = running ? "true" : "false";

  return (
    <>
      <div className="wave-bg" data-running={state} data-ready={ready ? "true" : "false"} aria-hidden="true">
        {[1, 2, 3].map(layer => (
          <svg key={layer} className={`wave wave-${layer}`} viewBox="0 0 2880 320" preserveAspectRatio="none" focusable="false">
            <path className="wave-fill" d={FILL} />
            {layer < 3 && <path className="wave-line" d={CURVE} vectorEffect="non-scaling-stroke" />}
          </svg>
        ))}
      </div>

      {ready && (
        <div className="wave-control" role="group" aria-label="Background animation">
          <span className="wave-indicator" data-running={state} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="wave-status" aria-live="polite">
            {running ? "Waves on" : "Waves off"}
          </span>
          <button
            type="button"
            className="wave-btn"
            aria-pressed={running}
            aria-label="Start background animation"
            title="Start background animation"
            onClick={() => choose(true)}
          >
            <Play size={12} aria-hidden="true" />
            <span>Start</span>
          </button>
          <button
            type="button"
            className="wave-btn"
            aria-pressed={!running}
            aria-label="Pause background animation"
            title="Pause background animation"
            onClick={() => choose(false)}
          >
            <Pause size={12} aria-hidden="true" />
            <span>Pause</span>
          </button>
        </div>
      )}
    </>
  );
}
