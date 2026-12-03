import type { BatchReport } from "./types";

const globalStore = globalThis as typeof globalThis & {
  __taskfoundryBatches?: Map<string, BatchReport>;
};

if (!globalStore.__taskfoundryBatches) {
  globalStore.__taskfoundryBatches = new Map();
}

const batches = globalStore.__taskfoundryBatches;

export function saveBatch(report: BatchReport) {
  batches.set(report.id, report);
  const ids = [...batches.keys()];
  for (const id of ids.slice(0, Math.max(0, ids.length - 12))) {
    batches.delete(id);
  }
}

export function loadBatch(id: string): BatchReport | undefined {
  return batches.get(id);
}
