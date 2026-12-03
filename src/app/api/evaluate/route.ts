import { loadBatch } from "@/lib/factory/store";
import { codebaseById } from "@/lib/factory/registry";
import { runSuite, suiteAccepted, suiteRejected } from "@/lib/factory/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: {
    batchId?: unknown;
    taskId?: unknown;
    preset?: unknown;
    source?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Send a JSON body." }, { status: 400 });
  }
  if (typeof body.batchId !== "string" || typeof body.taskId !== "string") {
    return Response.json({ error: "batchId and taskId are required." }, { status: 400 });
  }
  const batch = loadBatch(body.batchId);
  if (!batch) {
    return Response.json(
      { error: "That batch is no longer in memory. Generate it again." },
      { status: 409 },
    );
  }
  const task = batch.tasks.find((item) => item.id === body.taskId);
  if (!task) {
    return Response.json({ error: "Task not found in that batch." }, { status: 404 });
  }
  let source = task.referenceSource;
  if (body.preset === "mutant") source = task.mutantSource;
  else if (body.preset === "paste") {
    if (typeof body.source !== "string" || body.source.trim().length === 0) {
      return Response.json({ error: "Paste a JavaScript module to run." }, { status: 400 });
    }
    if (body.source.length > 40_000) {
      return Response.json({ error: "Pasted source is limited to 40000 characters." }, { status: 400 });
    }
    source = body.source;
  } else if (body.preset !== "reference") {
    return Response.json({ error: "preset must be reference, mutant, or paste." }, { status: 400 });
  }
  try {
    const codebase = codebaseById(batch.codebaseId);
    const result = await runSuite({
      fixtureRoot: codebase.root,
      solutionFilename: task.solutionFilename,
      solutionSource: source,
      testSource: task.testSource,
    });
    return Response.json({
      preset: body.preset,
      accepted: suiteAccepted(result),
      rejected: suiteRejected(result),
      result,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The suite did not run";
    return Response.json({ error: message }, { status: 500 });
  }
}
