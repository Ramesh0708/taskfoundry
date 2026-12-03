export type Difficulty = "intro" | "standard" | "adversarial";

export type TestCase = {
  name: string;
  visibility: "public" | "hidden";
  input: Record<string, unknown>;
  expected: Record<string, unknown>;
};

export type SuiteTest = {
  name: string;
  status: "pass" | "fail";
  error?: string;
};

export type SuiteResult = {
  passed: number;
  failed: number;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  tests: SuiteTest[];
  stderr: string;
};

export type TaskValidation = {
  reference: SuiteResult;
  mutant: SuiteResult;
  referenceAccepted: boolean;
  mutantRejected: boolean;
};

export type TaskRecord = {
  id: string;
  seed: number;
  family: string;
  familyTitle: string;
  difficulty: Difficulty;
  title: string;
  summary: string;
  variation: "parameters" | "fixtures";
  requirements: string[];
  touchpoints: string[];
  exportName: string;
  solutionFilename: string;
  signature: string;
  prompt: string;
  referenceSource: string;
  mutantSource: string;
  mutantReason: string;
  testSource: string;
  publicTestSource: string;
  publicCases: TestCase[];
  hiddenCaseCount: number;
  params: Record<string, unknown>;
  validation?: TaskValidation;
};

export type LlmNote = {
  mode: "template" | "llm";
  model: string | null;
  note: string;
};

export type BatchReport = {
  id: string;
  generatedAt: string;
  codebaseId: string;
  codebaseName: string;
  seed: number;
  count: number;
  llm: LlmNote;
  repeatability: {
    canonicalHash: string;
    secondHash: string;
    match: boolean;
  };
  variation: {
    taskCount: number;
    uniqueFamilies: number;
    uniqueTaskIds: number;
    parameterisedTasks: number;
    sameFamilyNextSeedDiffers: boolean;
  };
  validation: {
    referenceAccepted: number;
    mutantRejected: number;
    total: number;
  };
  tasks: TaskRecord[];
};

export type ExportInfo = {
  name: string;
  kind: string;
};

export type AnalyzedFile = {
  path: string;
  source: string;
  exports: ExportInfo[];
};

export type CodebaseAnalysis = {
  root: string;
  files: AnalyzedFile[];
  exportNames: string[];
};
