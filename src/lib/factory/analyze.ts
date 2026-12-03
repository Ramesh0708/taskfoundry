import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import type { AnalyzedFile, CodebaseAnalysis, ExportInfo } from "./types";

const SOURCE = /\.(js|mjs|cjs|ts|tsx)$/;

function extractExports(source: string, fileName: string): ExportInfo[] {
  const scriptKind = fileName.endsWith(".ts") || fileName.endsWith(".tsx")
    ? ts.ScriptKind.TS
    : ts.ScriptKind.JS;
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
  const found: ExportInfo[] = [];

  function isExported(node: ts.Node): boolean {
    if (!ts.canHaveModifiers(node)) return false;
    return (ts.getModifiers(node) ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    );
  }

  function visit(node: ts.Node) {
    const exported = isExported(node);
    if (exported && ts.isFunctionDeclaration(node) && node.name) {
      found.push({ name: node.name.text, kind: "function" });
    } else if (exported && ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          found.push({ name: declaration.name.text, kind: "variable" });
        }
      }
    } else if (
      ts.isExportDeclaration(node) &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause)
    ) {
      for (const element of node.exportClause.elements) {
        found.push({ name: element.name.text, kind: "reexport" });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

function walk(dir: string, root: string, files: AnalyzedFile[]) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, root, files);
      continue;
    }
    if (!SOURCE.test(entry.name) || entry.name.includes(".test.")) continue;
    const source = fs.readFileSync(full, "utf8");
    const relative = path.relative(root, full).split(path.sep).join("/");
    files.push({
      path: relative,
      source,
      exports: extractExports(source, entry.name),
    });
  }
}

export function analyzeCodebase(root: string): CodebaseAnalysis {
  if (!fs.existsSync(root)) {
    throw new Error(`Codebase not found at ${root}`);
  }
  const files: AnalyzedFile[] = [];
  walk(root, root, files);
  files.sort((a, b) => a.path.localeCompare(b.path));
  const exportNames = [
    ...new Set(files.flatMap((file) => file.exports.map((item) => item.name))),
  ].sort();
  return { root, files, exportNames };
}
