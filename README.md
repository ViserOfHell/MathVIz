# MathViz

An interactive function plotter and math exploration tool for the browser. Type one or more functions of `x`, see each one typeset with KaTeX, inspect roots, extrema, and intersections on an interactive graph, or ask **Ask MathViz** in natural language to plot and explain curves.

Built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **mathjs**, **function-plot**, and **KaTeX**. All expression parsing, numerical analysis, and plotting run safely in your browser/app—with optional AI interpretation powered either **locally for free via Ollama** (e.g. `qwen3.5:2b`) or via **Anthropic Claude**.

## Features

- **Multiple functions** — Start with two (a quadratic and `sin(x)`), add up to 8, or remove any row. Each function gets its own color, input row, and live KaTeX preview.
- **Ask MathViz (AI assistant)** — Describe what you want to explore in plain language (e.g. *"compare sin(x) and cos(x) from -pi to pi"*). A two-step structured pipeline plans the plot, MathViz computes exact numerical roots, extrema, intersections, and derivatives locally, and the model writes a grounded explanation.
- **Typeset formulas** — Every valid expression is rendered with KaTeX both in its row and in the graph legend, e.g. `f₁(x) = x² − 4x + 3`.
- **Interactive graph** — Scroll (or pinch) to zoom, drag to pan, and hover to inspect. A readout at the top-left of the plot shows the pointer's `x`/`y` coordinates, a marker snaps to the nearest curve, and key points (roots, extrema, intersections) can be highlighted.
- **In-place editing** — Changing an expression redraws the curves without resetting your current zoom/pan. **Reset view** returns to the default `[-10, 10] × [-10, 10]` window.
- **Friendly errors** — Invalid input shows a short, plain-language message under the row and is never plotted. Blank rows are simply ignored.
- **Examples** — One-click chips (`sin(x)`, `x^3 - 3x`, `1 / x`, `sqrt(x)`, `e^x`, `|x|`) fill an empty row or add a new one.
- **Light and dark mode** — A header toggle switches themes, the choice is saved in `localStorage` (`mathviz-theme`), and on first visit the app follows the system color scheme.
- **Responsive** — A two-column layout on large screens and a single column on smaller ones, with no horizontal overflow down to 320px.

## Getting Started

Requires **Node.js 20.9 or newer** (Next.js 16) and npm.

```bash
git clone <your-repo-url>
cd MathViz
npm install
npm run dev
```

Open <http://localhost:3000>.

To run the production build locally:

```bash
npm run build
npm start
```

### Setting Up "Ask MathViz" (AI Assistant)

Copy `.env.example` to `.env.local` and choose one of the two providers:

#### Option 1: Free & Local with Ollama (Recommended for local use)

1. Install [Ollama](https://ollama.com) and pull a model (for example `qwen3.5:2b` for fast CPU/GPU responses or `qwen3.5:4b`):
   ```bash
   ollama pull qwen3.5:2b
   ```
2. Make sure Ollama is running (`ollama serve`).
3. Add to `.env.local`:
   ```env
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_MODEL=qwen3.5:2b
   ```
4. Restart the Next.js server.

#### Option 2: Anthropic Claude

1. Add your key from <https://console.anthropic.com> to `.env.local`:
   ```env
   ANTHROPIC_API_KEY=your_api_key_here
   ```
2. Restart the Next.js server.

*(Note: When `OLLAMA_MODEL` is set, MathViz uses Ollama; otherwise it uses `ANTHROPIC_API_KEY`.)*

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the development server (Turbopack) on port 3000. |
| `npm run build` | Create an optimized production build. |
| `npm start` | Serve the production build. |
| `npm run lint` | Run ESLint. |
| `npm run typecheck` | Type-check with `tsc --noEmit`. |
| `npm test` | Run the unit tests once with Vitest. |
| `npm run test:watch` | Run the tests in watch mode. |

> On Windows PowerShell, if `npm` is blocked by an execution-policy prompt (`npm.ps1`), use `npm.cmd` / `npx.cmd` instead (for example `npm.cmd test`).

## How to Use

1. Edit a function in the **Functions** panel. Valid functions show a formula preview; invalid ones show an error.
2. Press **Enter** or click **Add function** to append a row (up to 8). Click the **×** on a row to remove it (at least one row always remains).
3. Use **Ask MathViz** to describe a math question or curve in natural language.
4. **Graph**: scroll to zoom, drag to pan, hover to see coordinates. **Reset view** restores the default window.
5. Use the sun/moon button in the header to switch between light and dark themes.

### Supported Syntax

| Kind | Examples |
| --- | --- |
| Variable | `x` |
| Constants | `pi`, `e`, `tau`, `phi` |
| Operators | `+`, `-`, `*`, `/`, `^` (power), `%` / `mod` (remainder), `!` (factorial), unary `-` / `+` |
| Implicit multiplication | `4x`, `2(x + 1)`, `(x - 1)(x + 1)`, `2sin(x)`, `3pi` |
| Absolute value | `abs(x)`, `\|x - 2\|`, `\|x\|` |
| Functions | `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `sinh`, `cosh`, `tanh`, `asinh`, `acosh`, `atanh`, `sqrt`, `cbrt`, `abs`, `exp`, `log` / `ln` (natural log), `log2`, `log10`, `floor`, `ceil`, `round`, `sign`, `min`, `max`, `pow`, `mod`, `nthRoot` |
| Optional prefix | `y = x^2 + 1`, `f(x) = x^2 + 1` |
| Unicode shorthand | `×`, `·`, `÷`, `−`, `π`, `√`, superscripts like `x²` or `x³` |

Notes:

- `log(x)` is the natural logarithm in mathjs, and `ln(x)` is provided as an alias for it. Use `log10(x)` for the base-10 logarithm.
- `|…|` is converted for simple, non-nested pairs. Use `abs(…)` when nesting.
- Expressions longer than 400 characters are rejected.
- Where a function is undefined (for example `sqrt(x)` for `x < 0`, `1 / x` at `0`, or `tan(x)` at its poles), the curve simply has a gap.

### Error Messages

Invalid input never crashes the page or plots a partial curve. Instead of raw parser output, the row shows a specific message, for example:

- `x^2 -` → *"The expression is incomplete — something is missing at the end. Check for a dangling operator (like "x +") or an unclosed "("."*
- `sin(x` → *"Missing a closing parenthesis ")"."*
- `foo(x) + 1` → *"Unknown function "foo". Try sin, cos, tan, log, ln, sqrt, abs, exp, floor or round."*
- `a = 5` → *"Assignments aren't supported. Enter just the expression in x, like x^2 + 1."*
- `[1, 2, 3]` or `{a: 1}` → *"This expression isn't supported. Use arithmetic (+, -, *, /, ^) and standard functions of x."*
- `"abc"` → *"Only real numbers are allowed in the expression."*
- `|x` → *"Unclosed absolute value bar '|'. Make sure every '|' has a matching pair."*

## Security Notes

User input is never executed as JavaScript:

- **mathjs, number-only instance.** Expressions are parsed by a `mathjs/number` instance (`math.parse`) and compiled with `node.compile()`, which walks mathjs' own AST. MathViz's code contains no `eval`, `new Function`, or `Function(...)` calls.
- **AST whitelist.** Before compiling, every node in the tree is checked. Only numeric constants, `x` plus the listed constants, arithmetic operators (`add`, `subtract`, `multiply`, `divide`, `pow`, `mod`, `unaryMinus`, `unaryPlus`, `factorial`), parentheses, and calls to whitelisted functions are accepted. Assignments, arrays, objects, strings, ranges, conditionals, and any other mathjs feature are rejected with a friendly message.
- **Safe evaluation.** The compiled evaluator only receives `{ x, ln: Math.log }`, returns `NaN` for non-numeric or undefined results, and is wrapped in `try/catch` so it never throws.
- **No expression strings reach function-plot.** function-plot's built-in `math-codegen` path evaluates string expressions with `new Function`. MathViz bypasses it entirely: each data series passes a `fn: (scope) => series.evaluate(Number(scope.x))` callback, so function-plot only samples the already-validated mathjs evaluator and never compiles a string. Curves are resampled live on zoom and pan.
- **KaTeX is rendered with `trust: false` and `throwOnError: false`.** The LaTeX comes from mathjs' `toTex()` output of the validated AST, and KaTeX renders it with HTML/`\href`/`\includegraphics` disabled.
- **Server-only AI keys.** `.env.local` is gitignored, and `OLLAMA_*` / `ANTHROPIC_API_KEY` are only read on the server in `src/app/api/interpret/route.ts`.
- **Guard tests.** `tests/safety.test.ts` scans `src/` to enforce the no-eval and safe-plotting rules automatically.

## Architecture

```
src/
  app/
    api/interpret/route.ts  POST /api/interpret endpoint (Ollama or Claude)
    layout.tsx              Metadata, Geist fonts, KaTeX CSS, pre-paint theme script
    page.tsx                Renders <MathViz />
    globals.css             Tailwind v4, light/dark tokens, KaTeX and function-plot overrides
    icon.svg                App icon
  components/
    MathViz.tsx             Client shell: function state, colors, examples, layout, dynamic Graph
    AskPanel.tsx            Natural-language prompt input for Ask MathViz
    AnswerPanel.tsx         AI explanation display and computed-point highlights
    FunctionPanel.tsx       "Functions" card: rows, add button, example chips, syntax help
    FunctionRow.tsx         One row: color dot, input, remove button, KaTeX preview or error
    Graph.tsx               function-plot wrapper: sizing, hover readout, markers, in-place redraw
    Katex.tsx               KaTeX render wrapper (trust off, errors don't throw)
    ThemeToggle.tsx         Light/dark toggle persisted to localStorage
    Icons.tsx               Inline SVG icons
  lib/
    expression.ts           Normalization, validation, error messages, LaTeX, evaluator
    analysis.ts             Numerical roots, extrema, intersections, and symbolic derivatives
    markers.ts              Graph point markers derived from analysis results
    interpret.ts            Shared types and validation constants for /api/interpret
    rate-limit.ts           Sliding-window rate limiter for the API route
    colors.ts               Curve palette (8 colors) and max function count
    format.ts               Locale-independent number formatting for readouts/tooltips
    server/
      model.ts              Provider-agnostic StructuredModel interface & ModelError
      ollama.ts             Local Ollama structured-output client
      claude.ts             Anthropic Claude structured-output client
      interpret.ts          Two-step AI interpretation & grounded explanation pipeline
      handler.ts            HTTP request validation, rate limiting, and error mapping
tests/
  expression.test.ts        Parsing, evaluation, LaTeX/KaTeX rendering, errors, fuzz input
  analysis.test.ts          Roots, extrema, intersections, derivatives
  markers.test.ts           Graph marker generation
  interpret.test.ts         Two-step AI pipeline & schema validation
  handler.test.ts           API handler validation, rate limiting, and error responses
  safety.test.ts            Static guards for the no-eval security rules
```

## Testing

```bash
npm test          # 166 tests across 6 files
npm run typecheck
npm run lint
npm run build
```

## Notes

- Default graph window is `[-10, 10]` on both axes. Zooming and panning are handled by function-plot (powered by d3); curves are re-evaluated across the visible domain as the window changes.
- Fonts (Geist / Geist Mono) and KaTeX fonts are self-hosted through `next/font` and the `katex` package; the plotting UI makes no external network requests at runtime.
- `next.config.ts` sets `allowedDevOrigins: ["127.0.0.1"]` so the dev server also works when opened as `http://127.0.0.1:3000`. This has no effect on production builds.
