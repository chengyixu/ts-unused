# ts-unused

Find unused exports in TypeScript projects using the TypeScript Compiler API.

Dead exports add confusion and bloat. `ts-unused` statically analyzes your project's AST to find every `export` that isn't imported anywhere else in the codebase, then optionally removes them.

## Install

```bash
npm install -g ts-unused
# or
npx ts-unused ./src
```

## Usage

```bash
# Scan a directory (default: ./src)
ts-unused ./src

# JSON output for CI pipelines
ts-unused --json ./src

# Auto-remove unused export keywords
ts-unused --fix ./src
```

## Output

```
src/utils/helpers.ts
  line 12  formatDate  (function)
  line 45  parseQuery  (function)

src/models/User.ts
  line 8   UserRole    (type)

---
15 files scanned, 42 total exports, 3 unused.
Run with --fix to auto-remove export keywords.
```

## JSON Output

```json
{
  "unused": [
    {
      "name": "formatDate",
      "file": "src/utils/helpers.ts",
      "line": 12,
      "column": 1,
      "kind": "function",
      "isDefault": false
    }
  ],
  "summary": {
    "unusedCount": 3,
    "totalExports": 42,
    "totalFiles": 15
  }
}
```

## CI Integration

`ts-unused` exits with code 1 when unused exports are found, making it easy to integrate into CI:

```yaml
# GitHub Actions
- run: npx ts-unused ./src --json
```

## How It Works

1. Discovers all `.ts` and `.tsx` files in the target directory
2. Creates a TypeScript program using the Compiler API
3. Walks the AST of each file to collect all exports (named, default, re-exports)
4. Walks the AST again to collect all imports (named, default, namespace, dynamic)
5. Cross-references exports against imports to find unused ones
6. Skips `index.ts` files (public API entry points) by default
7. Skips `node_modules`, `dist`, and `.d.ts` files

## Options

| Flag | Description |
|------|-------------|
| `-h, --help` | Show help |
| `-v, --version` | Show version |
| `--fix` | Remove `export` keyword from unused exports |
| `--json` | JSON output |

## What It Detects

- `export function foo()` not imported anywhere
- `export class Bar` not imported anywhere
- `export const/let/var` not imported anywhere
- `export interface` / `export type` not imported anywhere
- `export enum` not imported anywhere
- `export default` not imported anywhere
- `export { foo, bar }` specifiers not imported anywhere

## What It Skips

- `index.ts` / `index.tsx` files (entry points / public API)
- `node_modules/` and `dist/` directories
- `.d.ts` declaration files
- Re-exports (`export { x } from './other'`) — these are pass-throughs
- Files imported via `import *` (namespace import uses all exports)
- Files imported via `export *` (barrel re-export)

## Programmatic API

```typescript
import { scan, fixUnusedExports } from "ts-unused";

const result = scan("./src");
console.log(result.unused); // UnusedExport[]

// Auto-fix
const fixes = fixUnusedExports(result.unused);
```

## License

MIT


<!-- minervacap-pre-hiklik-promotion -->
> **Discover Klik:** https://pre.hiklik.ai/
<!-- /minervacap-pre-hiklik-promotion -->
