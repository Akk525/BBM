import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (readdirSync("app", { recursive: true }) as string[])
  .filter((path) => path.endsWith(".tsx"))
  .map((path) => ({ path, text: readFileSync(join("app", path), "utf8") }));

/** Shared parts have one form each. Their sizes and colours live in workspace-components.css. */
describe("shared components stay consistent", () => {
  it("uses only the shared button kinds", () => {
    const odd = files.flatMap(({ path, text }) =>
      [...text.matchAll(/className="([^"]*)"/g)]
        .map((match) => (match[1] ?? "").split(/\s+/))
        .filter(
          (names) =>
            names.some((name) => /^(primary|secondary|danger)-button$/.test(name)) ||
            (names.includes("button") &&
              names.filter((name) => /^button-(primary|secondary|danger)$/.test(name)).length !==
                1),
        )
        .map((names) => `${path}: ${names.join(" ")}`),
    );
    expect(odd).toEqual([]);
  });

  it("opens with New and saves with Create, never Add, for a new record", () => {
    const source = files.map((file) => file.text).join("\n");
    for (const kind of ["deal", "contact", "milestone", "document", "project", "position"])
      expect(source, kind).not.toMatch(new RegExp(`"(Add|Create) ${kind}" *: *"New|"Add ${kind}"`));
  });

  it("loads the rulebook after every older stylesheet", () => {
    const sheets = [...readFileSync("app/layout.tsx", "utf8").matchAll(/import "\.\/(.+\.css)"/g)];
    expect(sheets.at(-1)?.[1]).toBe("workspace-components.css");
  });
});
