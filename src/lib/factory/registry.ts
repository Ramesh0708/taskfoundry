import path from "node:path";
import { FAMILIES, type FamilySpec } from "./specs";

export type CodebaseMeta = {
  id: string;
  name: string;
  place: string;
  summary: string;
  root: string;
};

export const CODEBASES: CodebaseMeta[] = [
  {
    id: "narmada-mart",
    name: "Narmada Mart",
    place: "Fictional grocery in Kothrud, Pune",
    summary:
      "Checkout prices are integer paise. The factory adds a feature beside pricing.js and tax.js instead of inventing a leetcode puzzle.",
    root: path.join(process.cwd(), "fixtures", "narmada-mart"),
  },
  {
    id: "pune-library",
    name: "Pune Central Library",
    place: "Fictional lending desk in Deccan",
    summary:
      "Membership tiers are student, public, and staff. The factory adds a desk rule beside the existing loan helpers.",
    root: path.join(process.cwd(), "fixtures", "pune-library"),
  },
];

export function codebaseById(id: string): CodebaseMeta {
  const codebase = CODEBASES.find((item) => item.id === id);
  if (!codebase) throw new Error(`Unknown codebase ${id}`);
  return codebase;
}

export function familiesFor(codebaseId: string): FamilySpec[] {
  return FAMILIES.filter((family) => family.codebaseId === codebaseId);
}
