import { analyzeCodebase } from "@/lib/factory/analyze";
import { llmConfigured } from "@/lib/factory/llm";
import { CODEBASES, familiesFor } from "@/lib/factory/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const codebases = CODEBASES.map((codebase) => {
    const analysis = analyzeCodebase(codebase.root);
    const families = familiesFor(codebase.id).map((family) => ({
      id: family.id,
      title: family.title,
      blurb: family.blurb,
      requiredExports: family.requiredExports,
      available: family.requiredExports.every((name) =>
        analysis.exportNames.includes(name),
      ),
    }));
    return {
      id: codebase.id,
      name: codebase.name,
      place: codebase.place,
      summary: codebase.summary,
      files: analysis.files.map((file) => ({
        path: file.path,
        exports: file.exports.map((item) => item.name),
      })),
      families,
    };
  });
  return Response.json({ codebases, llmConfigured: llmConfigured() });
}
