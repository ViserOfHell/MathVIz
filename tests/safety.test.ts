import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const srcDir = fileURLToPath(new URL("../src", import.meta.url));

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      files.push(full);
    }
  }
  return files;
}

function relative(file: string): string {
  return path.relative(srcDir, file).split(path.sep).join("/");
}

describe("expression safety", () => {
  it("never uses eval or the Function constructor in application code", () => {
    const forbidden = /\beval\s*\(|new\s+Function\s*\(|\bFunction\s*\(/;
    const offenders = sourceFiles(srcDir).filter((file) =>
      forbidden.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("feeds function-plot a compiled callback, never an expression string", () => {
    const graphSource = readFileSync(path.join(srcDir, "components", "Graph.tsx"), "utf8");
    expect(graphSource).toMatch(/fn:\s*\(scope\)\s*=>/);
    expect(graphSource).not.toMatch(/\bfn:\s*["'`]/);
  });

  it("draws markers from numeric coordinates and placeholder callbacks only", () => {
    const graphSource = readFileSync(path.join(srcDir, "components", "Graph.tsx"), "utf8");
    expect(graphSource).toMatch(/points:\s*\[\[marker\.x,\s*marker\.y\]\]/);
    expect(graphSource).toMatch(/location:\s*\[marker\.x,\s*marker\.y\]/);
    expect(graphSource).toMatch(/fn:\s*\(\)\s*=>\s*Number\.NaN/);
    expect(graphSource).not.toMatch(/\bpoints:\s*["'`]/);
    expect(graphSource).not.toMatch(/\blocation:\s*["'`]/);
  });

  it("never calls mathjs evaluate on a raw string", () => {
    const libFiles = sourceFiles(srcDir).filter((file) => file.includes(`${path.sep}lib${path.sep}`));
    for (const file of libFiles) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/\bmath\.evaluate\s*\(/);
      expect(source).not.toMatch(/\bmath\.compile\s*\(\s*["'`]/);
    }
  });
});

describe("server-only AI integration", () => {
  const files = sourceFiles(srcDir);

  it("keeps the Anthropic SDK and API key inside server-only modules", () => {
    const allowed = (file: string) => {
      const rel = relative(file);
      return rel.startsWith("lib/server/") || rel.startsWith("app/api/");
    };
    const offenders = files.filter((file) => {
      if (allowed(file)) return false;
      const source = readFileSync(file, "utf8");
      return source.includes("@anthropic-ai/sdk") || source.includes("ANTHROPIC_API_KEY");
    });
    expect(offenders.map(relative)).toEqual([]);
  });

  it("never exposes an API key through NEXT_PUBLIC_ variables", () => {
    const offenders = files.filter((file) => {
      const source = readFileSync(file, "utf8");
      return /NEXT_PUBLIC_[A-Z_]*(ANTHROPIC|CLAUDE|API_KEY)/.test(source);
    });
    expect(offenders.map(relative)).toEqual([]);
  });

  it("only marks components as client where they never touch the SDK", () => {
    const clientFiles = files.filter((file) =>
      /^\s*["']use client["']/.test(readFileSync(file, "utf8")),
    );
    expect(clientFiles.length).toBeGreaterThan(0);
    for (const file of clientFiles) {
      const source = readFileSync(file, "utf8");
      expect(source, relative(file)).not.toContain("@anthropic-ai/sdk");
      expect(source, relative(file)).not.toContain("ANTHROPIC_API_KEY");
      expect(source, relative(file)).not.toMatch(/process\.env/);
    }
  });

  it("returns user-safe error payloads rather than upstream messages", () => {
    const handlerSource = readFileSync(path.join(srcDir, "lib", "server", "handler.ts"), "utf8");
    // Errors are mapped to fixed, code-authored messages.
    expect(handlerSource).not.toMatch(/message:\s*error\.message/);
    expect(handlerSource).toMatch(/no-store/);
  });

  it("sends requests to Claude through Anthropic's API with structured outputs", () => {
    const claudeSource = readFileSync(path.join(srcDir, "lib", "server", "claude.ts"), "utf8");
    expect(claudeSource).toContain('CLAUDE_MODEL = "claude-sonnet-5-6"');
    expect(claudeSource).toContain("output_config");
    expect(claudeSource).toContain('type: "json_schema"');
    expect(claudeSource).not.toContain("dangerouslyAllowBrowser");
  });
});
