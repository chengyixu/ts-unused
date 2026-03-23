#!/usr/bin/env node

import { scan } from "./scanner";
import { fixUnusedExports } from "./fixer";
import { formatText, formatJson, formatFixResults } from "./formatter";

const VERSION = "1.0.0";

function printHelp() {
  console.log(`
ts-unused v${VERSION} — Find unused exports in TypeScript projects

USAGE
  ts-unused [directory]     Scan directory for unused exports (default: ./src)
  ts-unused --fix [dir]     Auto-remove export keywords from unused exports
  ts-unused --json [dir]    Output results as JSON (for CI pipelines)

OPTIONS
  -h, --help                Show this help message
  -v, --version             Show version
  --fix                     Remove 'export' keyword from unused exports
  --json                    Output JSON instead of human-readable text
  --include-index           Include index.ts files in analysis (skipped by default)

EXAMPLES
  ts-unused ./src                 Scan src directory
  ts-unused --json ./lib          JSON output for CI
  ts-unused --fix ./src           Auto-fix unused exports
  ts-unused                       Scan ./src by default
`);
}

function main() {
  const args = process.argv.slice(2);

  let targetDir = "./src";
  let jsonOutput = false;
  let fix = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    switch (arg) {
      case "-h":
      case "--help":
        printHelp();
        process.exit(0);
      case "-v":
      case "--version":
        console.log(`ts-unused v${VERSION}`);
        process.exit(0);
      case "--json":
        jsonOutput = true;
        break;
      case "--fix":
        fix = true;
        break;
      default:
        if (!arg.startsWith("-")) {
          targetDir = arg;
        } else {
          console.error(`Unknown option: ${arg}`);
          printHelp();
          process.exit(1);
        }
    }
  }

  try {
    const result = scan(targetDir);

    if (fix) {
      const fixResults = fixUnusedExports(result.unused);
      if (jsonOutput) {
        console.log(
          JSON.stringify(
            {
              fixes: fixResults.map((r) => ({
                file: r.file,
                removedExports: r.removedExports,
                success: r.success,
                error: r.error,
              })),
            },
            null,
            2
          )
        );
      } else {
        console.log(formatFixResults(fixResults));
      }
    } else if (jsonOutput) {
      console.log(formatJson(result));
    } else {
      console.log(formatText(result));
    }

    // Exit with code 1 if there are unused exports (useful for CI)
    if (!fix && result.unused.length > 0) {
      process.exit(1);
    }
  } catch (err: any) {
    if (jsonOutput) {
      console.error(JSON.stringify({ error: err.message }));
    } else {
      console.error(`Error: ${err.message}`);
    }
    process.exit(2);
  }
}

main();
