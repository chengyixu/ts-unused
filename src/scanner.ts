import * as ts from "typescript";
import * as path from "path";
import * as fs from "fs";

export interface ExportInfo {
  name: string;
  file: string;
  line: number;
  column: number;
  kind: string;
  isDefault: boolean;
  node: ts.Node;
}

export interface ImportReference {
  name: string;
  fromFile: string;
  toFile: string;
}

export interface UnusedExport {
  name: string;
  file: string;
  line: number;
  column: number;
  kind: string;
  isDefault: boolean;
}

export interface ScanResult {
  unused: UnusedExport[];
  totalExports: number;
  totalFiles: number;
  scannedFiles: string[];
}

function getExportKind(node: ts.Node): string {
  if (ts.isFunctionDeclaration(node)) return "function";
  if (ts.isClassDeclaration(node)) return "class";
  if (ts.isInterfaceDeclaration(node)) return "interface";
  if (ts.isTypeAliasDeclaration(node)) return "type";
  if (ts.isEnumDeclaration(node)) return "enum";
  if (ts.isVariableStatement(node)) return "variable";
  if (ts.isVariableDeclaration(node)) return "variable";
  if (ts.isExportAssignment(node)) return "default";
  if (ts.isExportSpecifier(node)) return "re-export";
  return "unknown";
}

function collectExports(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker
): ExportInfo[] {
  const exports: ExportInfo[] = [];
  const filePath = sourceFile.fileName;

  function visit(node: ts.Node) {
    // Named export declarations: export function foo(), export class Bar, etc.
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node)
    ) {
      const modifiers = ts.canHaveModifiers(node)
        ? ts.getModifiers(node)
        : undefined;
      if (modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
        const isDefault =
          modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ??
          false;
        const name = node.name?.getText(sourceFile) ?? "default";
        const { line, character } =
          sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        exports.push({
          name: isDefault ? "default" : name,
          file: filePath,
          line: line + 1,
          column: character + 1,
          kind: getExportKind(node),
          isDefault,
          node,
        });
      }
    }

    // export const / export let / export var
    if (ts.isVariableStatement(node)) {
      const modifiers = ts.getModifiers(node);
      if (modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
        for (const decl of node.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            const { line, character } =
              sourceFile.getLineAndCharacterOfPosition(
                decl.getStart(sourceFile)
              );
            exports.push({
              name: decl.name.text,
              file: filePath,
              line: line + 1,
              column: character + 1,
              kind: "variable",
              isDefault: false,
              node,
            });
          }
        }
      }
    }

    // export default expression
    if (ts.isExportAssignment(node) && !node.isExportEquals) {
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(
        node.getStart(sourceFile)
      );
      exports.push({
        name: "default",
        file: filePath,
        line: line + 1,
        column: character + 1,
        kind: "default",
        isDefault: true,
        node,
      });
    }

    // export { foo, bar } or export { foo as bar }
    if (ts.isExportDeclaration(node) && node.exportClause) {
      if (ts.isNamedExports(node.exportClause)) {
        // Skip re-exports from other modules (export { x } from './other')
        // These are pass-throughs, not local exports to track
        if (node.moduleSpecifier) return;

        for (const spec of node.exportClause.elements) {
          const name = (spec.name || spec.propertyName)?.getText(sourceFile);
          if (name) {
            const { line, character } =
              sourceFile.getLineAndCharacterOfPosition(
                spec.getStart(sourceFile)
              );
            exports.push({
              name,
              file: filePath,
              line: line + 1,
              column: character + 1,
              kind: "re-export",
              isDefault: name === "default",
              node: spec,
            });
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return exports;
}

function collectImports(
  sourceFile: ts.SourceFile,
  program: ts.Program
): ImportReference[] {
  const imports: ImportReference[] = [];
  const filePath = sourceFile.fileName;
  const compilerOptions = program.getCompilerOptions();

  function resolveModule(specifier: string): string | null {
    const resolved = ts.resolveModuleName(
      specifier,
      filePath,
      compilerOptions,
      ts.sys
    );
    return resolved.resolvedModule?.resolvedFileName ?? null;
  }

  function visit(node: ts.Node) {
    // import { foo } from './bar'
    // import foo from './bar'
    // import * as foo from './bar'
    if (ts.isImportDeclaration(node) && node.moduleSpecifier) {
      const specifier = (node.moduleSpecifier as ts.StringLiteral).text;
      // Only track relative imports (project-internal)
      if (!specifier.startsWith(".")) {
        return;
      }

      const resolved = resolveModule(specifier);
      if (!resolved) return;

      const importClause = node.importClause;
      if (!importClause) return;

      // import foo from './bar' (default import)
      if (importClause.name) {
        imports.push({
          name: "default",
          fromFile: filePath,
          toFile: resolved,
        });
      }

      // import { foo, bar } from './baz'
      if (
        importClause.namedBindings &&
        ts.isNamedImports(importClause.namedBindings)
      ) {
        for (const spec of importClause.namedBindings.elements) {
          const importedName = spec.propertyName
            ? spec.propertyName.getText(sourceFile)
            : spec.name.getText(sourceFile);
          imports.push({
            name: importedName,
            fromFile: filePath,
            toFile: resolved,
          });
        }
      }

      // import * as foo from './bar' (namespace import uses everything)
      if (
        importClause.namedBindings &&
        ts.isNamespaceImport(importClause.namedBindings)
      ) {
        imports.push({
          name: "*",
          fromFile: filePath,
          toFile: resolved,
        });
      }
    }

    // Dynamic imports: import('./foo')
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const specifier = node.arguments[0].text;
      if (specifier.startsWith(".")) {
        const resolved = resolveModule(specifier);
        if (resolved) {
          imports.push({
            name: "*",
            fromFile: filePath,
            toFile: resolved,
          });
        }
      }
    }

    // Re-exports: export { foo } from './bar' — the target module's export IS used
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const specifier = (node.moduleSpecifier as ts.StringLiteral).text;
      if (!specifier.startsWith(".")) return;

      const resolved = resolveModule(specifier);
      if (!resolved) return;

      // export * from './bar'
      if (!node.exportClause) {
        imports.push({
          name: "*",
          fromFile: filePath,
          toFile: resolved,
        });
        return;
      }

      if (ts.isNamedExports(node.exportClause)) {
        for (const spec of node.exportClause.elements) {
          const originalName = spec.propertyName
            ? spec.propertyName.getText(sourceFile)
            : spec.name.getText(sourceFile);
          imports.push({
            name: originalName,
            fromFile: filePath,
            toFile: resolved,
          });
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return imports;
}

function findTsFiles(dir: string): string[] {
  const files: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") {
        continue;
      }
      files.push(...findTsFiles(fullPath));
    } else if (
      entry.isFile() &&
      /\.(ts|tsx)$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts")
    ) {
      files.push(fullPath);
    }
  }

  return files;
}

function findTsConfig(dir: string): string | undefined {
  let current = path.resolve(dir);
  while (true) {
    const candidate = path.join(current, "tsconfig.json");
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

export function scan(targetDir: string): ScanResult {
  const absDir = path.resolve(targetDir);

  if (!fs.existsSync(absDir)) {
    throw new Error(`Directory not found: ${absDir}`);
  }

  const tsFiles = findTsFiles(absDir);
  if (tsFiles.length === 0) {
    return { unused: [], totalExports: 0, totalFiles: 0, scannedFiles: [] };
  }

  // Try to find tsconfig.json
  const tsconfigPath = findTsConfig(absDir);
  let compilerOptions: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    esModuleInterop: true,
    allowJs: true,
    strict: false,
    skipLibCheck: true,
    baseUrl: absDir,
  };

  if (tsconfigPath) {
    const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    if (!configFile.error) {
      const parsed = ts.parseJsonConfigFileContent(
        configFile.config,
        ts.sys,
        path.dirname(tsconfigPath)
      );
      compilerOptions = { ...compilerOptions, ...parsed.options };
    }
  }

  const program = ts.createProgram(tsFiles, compilerOptions);
  const checker = program.getTypeChecker();

  // Phase 1: Collect all exports
  const allExports: ExportInfo[] = [];
  for (const file of tsFiles) {
    const sourceFile = program.getSourceFile(file);
    if (sourceFile) {
      allExports.push(...collectExports(sourceFile, checker));
    }
  }

  // Phase 2: Collect all imports
  const allImports: ImportReference[] = [];
  for (const file of tsFiles) {
    const sourceFile = program.getSourceFile(file);
    if (sourceFile) {
      allImports.push(...collectImports(sourceFile, program));
    }
  }

  // Phase 3: Determine which exports are used
  // Build a map: normalizedFilePath -> Set of imported names
  const usedMap = new Map<string, Set<string>>();

  for (const imp of allImports) {
    const normalized = path.resolve(imp.toFile);
    if (!usedMap.has(normalized)) {
      usedMap.set(normalized, new Set());
    }
    usedMap.get(normalized)!.add(imp.name);
  }

  // Phase 4: Find unused exports
  const unused: UnusedExport[] = [];

  for (const exp of allExports) {
    const normalizedFile = path.resolve(exp.file);
    const usedNames = usedMap.get(normalizedFile);

    // If the file has a wildcard import (* import), all exports are considered used
    if (usedNames?.has("*")) continue;

    // Check if this specific export is imported anywhere
    if (!usedNames || !usedNames.has(exp.name)) {
      // Entry points (index.ts files) are typically public API — skip them by default
      const basename = path.basename(exp.file);
      if (basename === "index.ts" || basename === "index.tsx") continue;

      unused.push({
        name: exp.name,
        file: exp.file,
        line: exp.line,
        column: exp.column,
        kind: exp.kind,
        isDefault: exp.isDefault,
      });
    }
  }

  // Sort by file then line
  unused.sort((a, b) => {
    const fileCmp = a.file.localeCompare(b.file);
    if (fileCmp !== 0) return fileCmp;
    return a.line - b.line;
  });

  return {
    unused,
    totalExports: allExports.length,
    totalFiles: tsFiles.length,
    scannedFiles: tsFiles,
  };
}
