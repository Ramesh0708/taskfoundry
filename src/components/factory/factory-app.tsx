"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckIcon, CopyIcon, DownloadIcon, Loader2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import type { BatchReport, SuiteResult, TaskRecord } from "@/lib/factory/types";

type FamilyCard = {
  id: string;
  title: string;
  blurb: string;
  requiredExports: string[];
  available: boolean;
};

type CodebaseCard = {
  id: string;
  name: string;
  place: string;
  summary: string;
  files: { path: string; exports: string[] }[];
  families: FamilyCard[];
};

type EvalPayload = {
  preset: string;
  accepted: boolean;
  rejected: boolean;
  result: SuiteResult;
};

function downloadJson(filename: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function modelPack(report: BatchReport) {
  return {
    note: "Prompts and public tests only. Hidden tests and the reference solution stay in the evaluator pack.",
    codebaseId: report.codebaseId,
    seed: report.seed,
    tasks: report.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      family: task.family,
      prompt: task.prompt,
      publicTests: task.publicTestSource,
    })),
  };
}

function CodeBlock({ code }: { code: string }) {
  return (
    <pre className="max-h-80 overflow-auto rounded-lg bg-[#241c16] p-3 text-[12px] leading-relaxed text-[#f6f1e7]">
      <code>{code}</code>
    </pre>
  );
}

function SuiteList({ result }: { result: SuiteResult }) {
  return (
    <div className="space-y-2">
      <p className="text-sm">
        {result.passed} passed, {result.failed} failed
        {result.timedOut ? ", timed out" : ""} in {result.durationMs} ms.
      </p>
      <ul className="max-h-56 space-y-1 overflow-auto text-sm">
        {result.tests.map((item) => (
          <li key={item.name} className="flex items-start gap-2">
            <span className={item.status === "pass" ? "text-primary" : "text-destructive"}>
              {item.status === "pass" ? "Pass" : "Fail"}
            </span>
            <span>
              {item.name}
              {item.error ? (
                <span className="block whitespace-pre-wrap text-muted-foreground">{item.error}</span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {result.stderr ? (
        <pre className="overflow-auto rounded-md bg-muted p-2 text-xs">{result.stderr}</pre>
      ) : null}
    </div>
  );
}

export function FactoryApp() {
  const [codebases, setCodebases] = useState<CodebaseCard[]>([]);
  const [llmConfigured, setLlmConfigured] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [codebaseId, setCodebaseId] = useState("narmada-mart");
  const [familyIds, setFamilyIds] = useState<string[]>([]);
  const [seed, setSeed] = useState("42");
  const [count, setCount] = useState("4");
  const [useLlm, setUseLlm] = useState(false);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState("");
  const [report, setReport] = useState<BatchReport | null>(null);
  const [taskId, setTaskId] = useState("");
  const [copied, setCopied] = useState(false);
  const [paste, setPaste] = useState("");
  const [evaluating, setEvaluating] = useState("");
  const [evalError, setEvalError] = useState("");
  const [evaluation, setEvaluation] = useState<EvalPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadingList(true);
      setLoadError("");
      try {
        const response = await fetch("/api/codebases");
        const body = (await response.json()) as {
          codebases?: CodebaseCard[];
          llmConfigured?: boolean;
          error?: string;
        };
        if (!response.ok) throw new Error(body.error || "Could not read the codebases");
        if (cancelled) return;
        const list = body.codebases ?? [];
        setCodebases(list);
        setLlmConfigured(Boolean(body.llmConfigured));
        const first = list.find((item) => item.id === "narmada-mart") ?? list[0];
        if (first) {
          setCodebaseId(first.id);
          setFamilyIds(first.families.filter((family) => family.available).map((family) => family.id));
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Could not read the codebases");
        }
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const codebase = codebases.find((item) => item.id === codebaseId) ?? null;
  const task = report?.tasks.find((item) => item.id === taskId) ?? report?.tasks[0] ?? null;

  const exportSummary = useMemo(() => {
    if (!codebase) return "";
    const names = codebase.files.flatMap((file) => file.exports);
    return names.join(", ");
  }, [codebase]);

  function chooseCodebase(nextId: string) {
    setCodebaseId(nextId);
    const next = codebases.find((item) => item.id === nextId);
    setFamilyIds(next?.families.filter((family) => family.available).map((family) => family.id) ?? []);
    setReport(null);
    setRunError("");
    setEvaluation(null);
    setPaste("");
  }

  function toggleFamily(id: string) {
    setFamilyIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  async function generate() {
    setRunning(true);
    setRunError("");
    setEvaluation(null);
    setReport(null);
    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          codebaseId,
          seed: Number(seed),
          count: Number(count),
          familyIds,
          useLlm,
        }),
      });
      const body = (await response.json()) as BatchReport & { error?: string };
      if (!response.ok) throw new Error(body.error || "Generation failed");
      setReport(body);
      setTaskId(body.tasks[0]?.id ?? "");
    } catch (error) {
      setRunError(error instanceof Error ? error.message : "Generation failed");
    } finally {
      setRunning(false);
    }
  }

  async function copyPrompt(value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  async function evaluate(preset: "reference" | "mutant" | "paste", current: TaskRecord) {
    if (!report) return;
    setEvaluating(preset);
    setEvalError("");
    setEvaluation(null);
    try {
      const response = await fetch("/api/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId: report.id,
          taskId: current.id,
          preset,
          source: preset === "paste" ? paste : undefined,
        }),
      });
      const body = (await response.json()) as EvalPayload & { error?: string };
      if (!response.ok) throw new Error(body.error || "Evaluation failed");
      setEvaluation(body);
    } catch (error) {
      setEvalError(error instanceof Error ? error.message : "Evaluation failed");
    } finally {
      setEvaluating("");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-medium tracking-[0.16em] text-primary uppercase">
            Innodata AI Hackathon · Coding Task Factory
          </p>
          <h1 className="font-heading text-4xl tracking-tight text-balance sm:text-5xl">Taskfoundry</h1>
          <p className="text-base text-pretty text-muted-foreground sm:text-lg">
            Turn a small codebase into feature tasks, each with a requirement list, a reference
            solution, and tests. The same spec produces all three, then Node runs them.
          </p>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" className="h-10">
              What this measures
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Evidence from a batch, not a standing score</DialogTitle>
              <DialogDescription>
                The four numbers on a finished batch are counted from that run.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm leading-relaxed">
              <p>
                <span className="font-medium">Reference solutions passed.</span> The generated
                solution was executed with <code>node --test</code> and every assertion passed.
              </p>
              <p>
                <span className="font-medium">Broken solutions caught.</span> A one-flag mutant of
                that solution failed at least one assertion. The flag drops a rule the hidden cases
                cover, such as expiry or the fine cap.
              </p>
              <p>
                <span className="font-medium">Distinct families and task ids.</span> A seed plans
                which families to emit. Parameters such as the discount cap or the borrow limit
                change the written rules.
              </p>
              <p>
                <span className="font-medium">Repeat compile.</span> The batch is compiled twice.
                The hash covers parameters, requirements, the reference source, and the tests. Model
                wording, when a key is set, is not part of that hash.
              </p>
            </div>
          </DialogContent>
        </Dialog>
      </header>

      <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section className="space-y-4" aria-label="Factory controls">
          <Card>
            <CardHeader>
              <CardTitle>Codebase</CardTitle>
              <CardDescription>The analyzer lists real exports before a family can run.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {loadingList ? <p className="text-sm text-muted-foreground">Reading fixture codebases…</p> : null}
              {loadError ? (
                <p className="text-sm text-destructive" role="alert">
                  {loadError}
                </p>
              ) : null}
              {codebases.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.id === codebaseId}
                  onClick={() => chooseCodebase(item.id)}
                  className={`w-full rounded-lg border px-3 py-3 text-left transition-colors ${
                    item.id === codebaseId
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:bg-muted"
                  }`}
                >
                  <span className="block font-medium">{item.name}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{item.place}</span>
                </button>
              ))}
              {codebase ? (
                <div className="space-y-2 text-sm">
                  <p>{codebase.summary}</p>
                  <p className="text-muted-foreground">Exports found: {exportSummary || "none"}.</p>
                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {codebase.files.map((file) => (
                      <li key={file.path}>
                        {file.path}
                        {file.exports.length ? ` · ${file.exports.join(", ")}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Batch</CardTitle>
              <CardDescription>Same seed, same tasks. A different seed changes the parameters.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="seed">Seed</Label>
                  <Input
                    id="seed"
                    inputMode="numeric"
                    value={seed}
                    onChange={(event) => setSeed(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="count">Tasks</Label>
                  <select
                    id="count"
                    value={count}
                    onChange={(event) => setCount(event.target.value)}
                    className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm"
                  >
                    {["1", "2", "3", "4", "5", "6"].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Families</legend>
                {codebase?.families.map((family) => (
                  <label key={family.id} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={familyIds.includes(family.id)}
                      disabled={!family.available}
                      onChange={() => toggleFamily(family.id)}
                    />
                    <span>
                      <span className="font-medium">{family.title}</span>
                      <span className="block text-muted-foreground">{family.blurb}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={useLlm}
                  onChange={(event) => setUseLlm(event.target.checked)}
                />
                <span>
                  <span className="font-medium">Rewrite prompts with a model</span>
                  <span className="block text-muted-foreground">
                    {llmConfigured
                      ? "A model API key is set. Tests still come from the spec. A rewrite that drops a rule is discarded."
                      : "No model API key is set, so the template prompt is kept even if this box is checked."}
                  </span>
                </span>
              </label>
              <Button
                className="h-10 w-full"
                disabled={running || familyIds.length === 0 || loadingList}
                onClick={() => void generate()}
              >
                {running ? <Loader2Icon className="animate-spin" /> : null}
                {running ? "Running reference and mutant suites" : "Generate and validate"}
              </Button>
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {running
                  ? "Compiling tasks, then executing each reference and each mutant with node --test."
                  : "A batch of four usually finishes in a few seconds."}
              </p>
            </CardContent>
          </Card>
        </section>

        <section className="min-w-0 space-y-4" aria-label="Batch results">
          {running ? (
            <Card>
              <CardHeader>
                <CardTitle>Running the batch</CardTitle>
                <CardDescription>
                  Compiling tasks from the seed, then executing each reference solution and each
                  broken solution with node --test.
                </CardDescription>
              </CardHeader>
            </Card>
          ) : null}

          {!report && !running && !runError ? (
            <Card>
              <CardHeader>
                <CardTitle>No batch yet</CardTitle>
                <CardDescription>
                  Pick Narmada Mart or the library, keep the seed, and generate. You will get the
                  prompt a model would see, the hidden tests, and the pass/fail evidence.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm leading-relaxed">
                <p>Each task is a feature beside code that already exists, not a puzzle written in isolation.</p>
                <p>
                  Narmada Mart is a fictional Kothrud grocery. Prices are integer paise. Pune Central
                  Library is a fictional lending desk. None of the products, books, or members are real
                  records.
                </p>
              </CardContent>
            </Card>
          ) : null}

          {runError ? (
            <Card>
              <CardHeader>
                <CardTitle>The batch did not validate</CardTitle>
                <CardDescription>The factory refused to emit a task whose reference failed or whose mutant passed.</CardDescription>
              </CardHeader>
              <CardContent>
                <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs" role="alert">
                  {runError}
                </pre>
              </CardContent>
            </Card>
          ) : null}

          {report ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>This run</CardTitle>
                  <CardDescription>
                    {report.codebaseName}, seed {report.seed}. {report.llm.note}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg bg-muted px-3 py-2">
                      <dt className="text-xs text-muted-foreground">Reference passed</dt>
                      <dd className="font-heading text-2xl">
                        {report.validation.referenceAccepted}/{report.validation.total}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-muted px-3 py-2">
                      <dt className="text-xs text-muted-foreground">Mutants caught</dt>
                      <dd className="font-heading text-2xl">
                        {report.validation.mutantRejected}/{report.validation.total}
                      </dd>
                    </div>
                    <div className="rounded-lg bg-muted px-3 py-2">
                      <dt className="text-xs text-muted-foreground">Distinct families</dt>
                      <dd className="font-heading text-2xl">{report.variation.uniqueFamilies}</dd>
                    </div>
                    <div className="rounded-lg bg-muted px-3 py-2">
                      <dt className="text-xs text-muted-foreground">Repeat hash</dt>
                      <dd className="font-heading text-2xl">
                        {report.repeatability.match ? "Match" : "Differ"}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-xs text-muted-foreground break-all">
                    Spec hash {report.repeatability.canonicalHash}. Second compile{" "}
                    {report.repeatability.secondHash}.{" "}
                    {report.variation.sameFamilyNextSeedDiffers
                      ? "The next seed changes parameters for the first family."
                      : "The next seed did not change the first family's parameters."}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={() => downloadJson(`taskfoundry-${report.codebaseId}-seed-${report.seed}.json`, report)}
                    >
                      <DownloadIcon />
                      Evaluator pack
                    </Button>
                    <Button variant="outline" onClick={() => downloadJson(`taskfoundry-model-pack-seed-${report.seed}.json`, modelPack(report))}>
                      <DownloadIcon />
                      Model pack
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <div className="flex gap-2 overflow-x-auto pb-1">
                {report.tasks.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTaskId(item.id);
                      setEvaluation(null);
                      setEvalError("");
                      setPaste("");
                    }}
                    className={`min-w-44 rounded-lg border px-3 py-2 text-left ${
                      task?.id === item.id ? "border-primary bg-primary/5" : "border-border bg-card"
                    }`}
                  >
                    <span className="block text-xs text-muted-foreground">Task {index + 1}</span>
                    <span className="block text-sm font-medium">{item.familyTitle}</span>
                  </button>
                ))}
              </div>

              {task ? <TaskDetail
                task={task}
                copied={copied}
                paste={paste}
                evaluating={evaluating}
                evalError={evalError}
                evaluation={evaluation}
                onCopy={() => void copyPrompt(task.prompt)}
                onPaste={setPaste}
                onEvaluate={(preset) => void evaluate(preset, task)}
              /> : null}
            </>
          ) : null}
        </section>
      </div>

      <footer className="border-t border-border pt-4 text-sm text-muted-foreground">
        <p>
          Solo prototype for Ramesh Choudhary, Pune. Shops, books, and members in the fixtures are
          fictional. Figures above are from the batch on screen.
        </p>
      </footer>
    </div>
  );
}

function TaskDetail({
  task,
  copied,
  paste,
  evaluating,
  evalError,
  evaluation,
  onCopy,
  onPaste,
  onEvaluate,
}: {
  task: TaskRecord;
  copied: boolean;
  paste: string;
  evaluating: string;
  evalError: string;
  evaluation: EvalPayload | null;
  onCopy: () => void;
  onPaste: (value: string) => void;
  onEvaluate: (preset: "reference" | "mutant" | "paste") => void;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{task.difficulty}</Badge>
          <Badge variant="outline">{task.family}</Badge>
          <Badge variant="outline">{task.hiddenCaseCount} hidden cases</Badge>
        </div>
        <CardTitle className="font-heading text-2xl">{task.title}</CardTitle>
        <CardDescription>{task.summary}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Add <code>{task.solutionFilename}</code> exporting <code>{task.signature}</code>. Touches{" "}
          {task.touchpoints.join(", ")}. {task.mutantReason}
        </p>
        <div className="flex flex-wrap gap-2 text-sm">
          <span>
            Reference suite: {task.validation?.reference.passed ?? 0} passed,{" "}
            {task.validation?.reference.failed ?? 0} failed.
          </span>
          <span>
            Mutant suite: {task.validation?.mutant.passed ?? 0} passed,{" "}
            {task.validation?.mutant.failed ?? 0} failed.
          </span>
        </div>
        <Separator />
        <Tabs defaultValue="prompt">
          <TabsList className="flex h-auto w-full flex-wrap">
            <TabsTrigger value="prompt">Prompt</TabsTrigger>
            <TabsTrigger value="tests">Tests</TabsTrigger>
            <TabsTrigger value="reference">Reference</TabsTrigger>
            <TabsTrigger value="rules">Rules</TabsTrigger>
          </TabsList>
          <TabsContent value="prompt" className="space-y-3">
            <div className="flex justify-end">
              <Button variant="outline" onClick={onCopy}>
                {copied ? <CheckIcon /> : <CopyIcon />}
                {copied ? "Copied" : "Copy prompt"}
              </Button>
            </div>
            <CodeBlock code={task.prompt} />
          </TabsContent>
          <TabsContent value="tests" className="space-y-3">
            <p className="text-sm text-muted-foreground">
              The evaluator file includes public cases, hidden cases, and one call into the existing
              module. The model pack download keeps only the public cases.
            </p>
            <CodeBlock code={task.testSource} />
          </TabsContent>
          <TabsContent value="reference" className="space-y-3">
            <p className="text-sm text-muted-foreground">
              This solution is hidden from the model under test. It is shown here so the reference
              can be checked.
            </p>
            <CodeBlock code={task.referenceSource} />
          </TabsContent>
          <TabsContent value="rules">
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              {task.requirements.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ol>
          </TabsContent>
        </Tabs>
        <Separator />
        <div className="space-y-3">
          <h3 className="font-heading text-xl">Run a solution against these tests</h3>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={evaluating !== ""}
              onClick={() => onEvaluate("reference")}
            >
              {evaluating === "reference" ? <Loader2Icon className="animate-spin" /> : null}
              Run reference
            </Button>
            <Button
              variant="outline"
              disabled={evaluating !== ""}
              onClick={() => onEvaluate("mutant")}
            >
              {evaluating === "mutant" ? <Loader2Icon className="animate-spin" /> : null}
              Run broken solution
            </Button>
            <Button disabled={evaluating !== "" || paste.trim().length === 0} onClick={() => onEvaluate("paste")}>
              {evaluating === "paste" ? <Loader2Icon className="animate-spin" /> : null}
              Run pasted module
            </Button>
          </div>
          <Textarea
            value={paste}
            onChange={(event) => onPaste(event.target.value)}
            placeholder={`export function ${task.exportName}(input) {\n  return {};\n}`}
            className="min-h-32 font-mono text-xs"
            aria-label="Pasted solution"
          />
          {evalError ? (
            <p className="text-sm text-destructive" role="alert">
              {evalError}
            </p>
          ) : null}
          {evaluation ? (
            <div className="rounded-lg border border-border p-3">
              <p className="mb-2 text-sm font-medium">
                {evaluation.preset === "paste" ? "Pasted module" : evaluation.preset}:{" "}
                {evaluation.accepted
                  ? "all tests passed"
                  : evaluation.rejected
                    ? "at least one test failed"
                    : "the suite did not finish cleanly"}
              </p>
              <SuiteList result={evaluation.result} />
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
