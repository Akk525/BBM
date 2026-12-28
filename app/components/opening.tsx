"use client";
import { useEffect, useState } from "react";
import { CubeArt } from "./blocks";

const LINES = [
  "Stacking blocks",
  "Waking the validators",
  "Feeding the nodes",
  "Polishing the chain",
];

/** Shown only while the browser is already loading the workspace. It never holds anyone back. */
export function Opening() {
  const [line, setLine] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setLine((value) => (value + 1) % LINES.length), 2600);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <main className="opening">
      <div className="opening-stack" aria-hidden="true">
        <CubeArt kind="violet" />
        <CubeArt kind="dark" />
        <CubeArt kind="violet" />
        <CubeArt kind="gold" />
      </div>
      <output>
        <span className="opening-line" aria-hidden="true">
          {LINES[line]}
        </span>
        Opening your workspace
      </output>
    </main>
  );
}
