import * as path from "path";
import { ScanResult, UnusedExport } from "./scanner";
import { FixResult } from "./fixer";

const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const RESET = "\x1b[0m";
const CYAN = "\x1b[36m";

function relativePath(filePath: string): string {
  return path.relative(process.cwd(), filePath);
}

export function formatText(result: ScanResult): string {
  const lines: string[] = [];

  if (result.unused.length === 0) {
    lines.push(`${GREEN}No unused exports found.${RESET}`);
    lines.push(
      `${DIM}Scanned ${result.totalFiles} files, ${result.totalExports} exports.${RESET}`
    );
    return lines.join("\n");
  }

  lines.push(
    `${RED}${BOLD}Found ${result.unused.length} unused export(s):${RESET}\n`
  );

  // Group by file
  const byFile = new Map<string, UnusedExport[]>();
  for (const u of result.unused) {
    const key = u.file;
    if (!byFile.has(key)) byFile.set(key, []);
    byFile.get(key)!.push(u);
  }

  for (const [file, exports] of byFile) {
    lines.push(`${CYAN}${relativePath(file)}${RESET}`);
    for (const exp of exports) {
      const tag = exp.isDefault ? "default" : exp.kind;
      lines.push(
        `  ${YELLOW}line ${exp.line}${RESET}  ${BOLD}${exp.name}${RESET}  ${DIM}(${tag})${RESET}`
      );
    }
    lines.push("");
  }

  lines.push(`${DIM}---${RESET}`);
  lines.push(
    `${DIM}${result.totalFiles} files scanned, ${result.totalExports} total exports, ${result.unused.length} unused.${RESET}`
  );
  lines.push(
    `${DIM}Run with ${BOLD}--fix${RESET}${DIM} to auto-remove export keywords.${RESET}`
  );

  return lines.join("\n");
}

export function formatJson(result: ScanResult): string {
  return JSON.stringify(
    {
      unused: result.unused.map((u) => ({
        name: u.name,
        file: relativePath(u.file),
        line: u.line,
        column: u.column,
        kind: u.kind,
        isDefault: u.isDefault,
      })),
      summary: {
        unusedCount: result.unused.length,
        totalExports: result.totalExports,
        totalFiles: result.totalFiles,
      },
    },
    null,
    2
  );
}

export function formatFixResults(results: FixResult[]): string {
  const lines: string[] = [];

  let totalRemoved = 0;
  let totalErrors = 0;

  for (const r of results) {
    if (r.success && r.removedExports.length > 0) {
      lines.push(
        `${GREEN}Fixed${RESET} ${CYAN}${relativePath(r.file)}${RESET}: removed export from ${BOLD}${r.removedExports.join(", ")}${RESET}`
      );
      totalRemoved += r.removedExports.length;
    } else if (!r.success) {
      lines.push(
        `${RED}Error${RESET} ${relativePath(r.file)}: ${r.error}`
      );
      totalErrors++;
    }
  }

  lines.push("");
  if (totalRemoved > 0) {
    lines.push(
      `${GREEN}${BOLD}Removed ${totalRemoved} unused export(s).${RESET}`
    );
  }
  if (totalErrors > 0) {
    lines.push(`${RED}${totalErrors} file(s) had errors.${RESET}`);
  }
  if (totalRemoved === 0 && totalErrors === 0) {
    lines.push(`${GREEN}Nothing to fix.${RESET}`);
  }

  return lines.join("\n");
}
