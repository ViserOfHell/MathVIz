"use client";

import katex from "katex";
import { useMemo } from "react";

interface KatexProps {
  /** KaTeX source (produced by mathjs' toTex / our expression engine). */
  latex: string;
  className?: string;
}

/**
 * Renders a LaTeX string with KaTeX.
 *
 * `trust` is disabled (KaTeX's default), so commands like \href or \htmlClass
 * are never rendered as raw HTML. The math itself comes from mathjs' own
 * LaTeX serializer, not from raw user input.
 */
export function Katex({ latex, className }: KatexProps) {
  const html = useMemo(
    () =>
      katex.renderToString(latex, {
        throwOnError: false,
        strict: "ignore",
        trust: false,
        output: "htmlAndMathml",
      }),
    [latex],
  );

  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
