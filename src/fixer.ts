import * as fs from "fs";
import * as path from "path";
import { UnusedExport } from "./scanner";

export interface FixResult {
  file: string;
  removedExports: string[];
  success: boolean;
  error?: string;
}

/**
 * Remove the `export` keyword from unused exports.
 * Groups fixes by file and applies them in reverse line order
 * to preserve line numbers for subsequent edits.
 */
export function fixUnusedExports(unused: UnusedExport[]): FixResult[] {
  // Group by file
  const byFile = new Map<string, UnusedExport[]>();
  for (const u of unused) {
    const key = path.resolve(u.file);
    if (!byFile.has(key)) byFile.set(key, []);
    byFile.get(key)!.push(u);
  }

  const results: FixResult[] = [];

  for (const [filePath, exports] of byFile) {
    try {
      let content = fs.readFileSync(filePath, "utf-8");
      const lines = content.split("\n");
      const removedExports: string[] = [];

      // Process in reverse line order so edits don't shift later lines
      const sorted = [...exports].sort((a, b) => b.line - a.line);

      for (const exp of sorted) {
        const lineIdx = exp.line - 1;
        if (lineIdx < 0 || lineIdx >= lines.length) continue;

        const line = lines[lineIdx];

        if (exp.isDefault) {
          // export default ... -> remove entire line/statement
          if (/^\s*export\s+default\s+/.test(line)) {
            // Find the end of the statement
            let endIdx = lineIdx;
            let braceDepth = 0;
            let inStatement = true;
            for (let i = lineIdx; i < lines.length && inStatement; i++) {
              for (const ch of lines[i]) {
                if (ch === "{") braceDepth++;
                if (ch === "}") braceDepth--;
              }
              if (
                braceDepth <= 0 &&
                (lines[i].trimEnd().endsWith(";") ||
                  lines[i].trimEnd().endsWith("}"))
              ) {
                endIdx = i;
                inStatement = false;
              }
            }
            lines.splice(lineIdx, endIdx - lineIdx + 1);
            removedExports.push(`default`);
          }
        } else if (exp.kind === "re-export") {
          // export { foo, bar } — remove just the specific specifier or the whole line
          // For simplicity, remove the export keyword to make it a local declaration
          // This case is complex; we'll just comment it out
          lines[lineIdx] = lines[lineIdx].replace(
            /\bexport\b\s*/,
            "/* removed: export */ "
          );
          removedExports.push(exp.name);
        } else {
          // export function/class/const/let/var/interface/type/enum
          // Just remove the `export` keyword, keeping the declaration local
          const replaced = line.replace(/\bexport\s+/, "");
          if (replaced !== line) {
            lines[lineIdx] = replaced;
            removedExports.push(exp.name);
          }
        }
      }

      const newContent = lines.join("\n");
      if (newContent !== content) {
        fs.writeFileSync(filePath, newContent, "utf-8");
      }

      results.push({
        file: filePath,
        removedExports,
        success: true,
      });
    } catch (err: any) {
      results.push({
        file: filePath,
        removedExports: [],
        success: false,
        error: err.message,
      });
    }
  }

  return results;
}
