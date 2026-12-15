import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CORE_SRC = fileURLToPath(new URL("../packages/core/src/", import.meta.url));

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });
}

describe("architecture: core stays host-agnostic", () => {
  const files = listSourceFiles(CORE_SRC);

  it("finds the core sources", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("never touches DOM globals", () => {
    for (const file of files) {
      const code = readFileSync(file, "utf8");
      expect(code, file).not.toMatch(
        /\b(document|window|navigator|HTMLCanvasElement|CanvasRenderingContext2D)\b/,
      );
    }
  });

  it("never imports the Obsidian SDK", () => {
    for (const file of files) {
      const code = readFileSync(file, "utf8");
      expect(code, file).not.toMatch(/from\s+["']obsidian["']/);
    }
  });
});