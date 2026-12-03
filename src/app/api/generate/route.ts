import { generateBatch } from "@/lib/factory/generate";
import { saveBatch } from "@/lib/factory/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: {
    codebaseId?: unknown;
    seed?: unknown;
    count?: unknown;
    familyIds?: unknown;
    useLlm?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Send a JSON body." }, { status: 400 });
  }
  try {
    const familyIds = Array.isArray(body.familyIds)
      ? body.familyIds.filter((item): item is string => typeof item === "string")
      : undefined;
    const report = await generateBatch({
      codebaseId: typeof body.codebaseId === "string" ? body.codebaseId : "",
      seed: Number(body.seed),
      count: Number(body.count),
      familyIds,
      useLlm: body.useLlm === true,
    });
    saveBatch(report);
    return Response.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not generate tasks";
    return Response.json({ error: message }, { status: 400 });
  }
}
