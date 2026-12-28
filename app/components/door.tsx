import type { ReactNode } from "react";
import { ThemeSelector } from "./theme-selector";

/** The two public screens: the club's name over a hill of blocks, and one panel to act in. */
export function Door({ children }: { children: ReactNode }) {
  return (
    <main className="door">
      <section className="door-welcome" aria-label="Boiler Blockchain Workspace">
        <h1>
          Boiler
          <br />
          Blockchain
          <br />
          <span>Workspace</span>
        </h1>
        <div className="door-hill" aria-hidden="true" />
      </section>
      <section className="door-panel" aria-live="polite">
        <ThemeSelector />
        <div className="door-content">{children}</div>
      </section>
    </main>
  );
}

const STEPS = [
  "Connect your wallet and sign to prove it is yours.",
  "Tell an administrator who you are.",
  "Come back and sign in once they say yes.",
];

/** `current` is 1 to 3 while someone is part way through, or 0 before they start. */
export function DoorSteps({ current = 0 }: { current?: number }) {
  return (
    <section className="door-steps">
      <h3>{current ? "Where you are" : "New here?"}</h3>
      <ol>
        {STEPS.map((step, index) => (
          <li
            key={step}
            data-done={index + 1 < current || undefined}
            aria-current={index + 1 === current ? "step" : undefined}
          >
            <span aria-hidden="true">{index + 1 < current ? "✓" : index + 1}</span>
            {step}
          </li>
        ))}
      </ol>
    </section>
  );
}
