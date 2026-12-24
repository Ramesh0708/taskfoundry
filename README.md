# Taskfoundry

A working prototype for the [Innodata AI Hackathon](https://hack2skill.com/event/innodata), entered by Ramesh Choudhary (Pune, solo).

Source: https://github.com/Ramesh0708/taskfoundry

It is a **Coding Task Factory**: it reads a small existing codebase and emits feature tasks, each with requirements, a reference solution, and automated tests. The same seeded spec produces all three. Node then runs the reference (it must pass) and a deliberately broken variant (it must fail).

## Track

**Coding Task Factory** (challenge 01 on the event page).

Visual Task Factory asks for synthetic images, visual questions, and checked answers about what a multimodal model sees. Doing that well needs an image pipeline and a vision model. This entry can prove the coding track without a model key: the tests execute. The event’s own example is a shopping feature (“add discount codes”), which is the Narmada Mart family in this repo. React and TypeScript are also the stack the entry is built in.

The event page lists two challenges and these weights:

| Criterion | Weight |
| --- | --- |
| Working implementation | 25% |
| Accuracy and validation | 25% |
| Meaningful variation | 20% |
| Originality and engineering | 15% |
| Practical impact and clarity | 15% |

Published deadline on the event page: **6 December 2026, 11:59 PM IST**. The note for this prototype said 11:55 PM IST. Use the timer on the participant dashboard.

## Problem

From the event page:

> Build a reusable system that creates realistic software development tasks, complete with requirements, working reference solutions, and automated tests.

The page asks for three things:

- A pipeline that generates coding tasks from an existing codebase.
- Reference implementations and tests that validate each task.
- Evidence that the system produces different, reliable, and repeatable challenges.

The FAQ asks for a working solution, source code, setup instructions, sample outputs, validation evidence, and a short technical explanation, submitted through the participant dashboard.

## Approach

A task is not a free-form model completion. A seeded spec decides the parameters (a 5% code named HARVEST with a minimum basket, a GST rate, a borrow limit, and so on). From that spec the factory writes:

1. The requirement lines (`R1`…`Rn`) a solver would see.
2. A reference JavaScript module.
3. Tests whose expected values come from a TypeScript oracle of the same rules.

One test in each file also calls a function that already exists in the fixture (`subtotal`, `gstPaise`, `isReferenceOnly`, `copiesAvailable`, `loanPeriodDays`, or `membershipTier`). The task is attached to that codebase.

Validation, per task:

- Run the reference with `node --test`. Every assertion must pass.
- Flip one flag in a copy of the reference (ignore expiry, waive remote pincodes, skip the fine cap, and similar). At least one assertion must fail.
- If either check fails, that batch is not returned.

Repeatability: the batch is compiled twice. A SHA-256 covers parameters, requirements, reference source, and tests. The two hashes are shown on the page. Prompt wording from an optional model is not part of the hash.

Variation: eight families, four on each codebase. The seed shuffles which families appear and draws their parameters. Seed 42 and seed 43 do not produce the same discount parameters. The UI says so only after it has compared them.

Optional model: set a key and tick “Rewrite prompts with a model”. `LLM_PROVIDER` selects OpenAI, Grok, or Claude. OpenAI and Grok use an OpenAI-compatible `POST /chat/completions` call. Claude uses the Anthropic Messages API. If the reply drops a requirement line, the filename, or the export name, the template prompt is kept. Tests and the reference solution are never taken from the model. With no key, no request is sent. The checked-in samples were produced with no key.

## Architecture

```
fixtures/narmada-mart/        fictional grocery, integer paise
fixtures/pune-library/        fictional lending desk
src/lib/factory/analyze.ts    TypeScript compiler lists real exports
src/lib/factory/specs.ts      families, rules, cases, reference source
src/lib/factory/oracles.ts    expected outputs for those cases
src/lib/factory/runner.ts     copies the fixture, runs node --test
src/lib/factory/generate.ts   batch, repeat hash, validation
src/lib/factory/llm.ts        optional prompt rewrite (OpenAI, Grok, Claude)
src/app/api/codebases         what the analyzer found
src/app/api/generate          build and validate a batch
src/app/api/evaluate          rerun reference, mutant, or pasted code
src/components/factory/       the page
samples/                      output of npm run sample for seed 42
```

Batches stay in memory on the server process. Restarting the dev server means generating again before “Run reference” will work. Downloads do not need that memory.

The two codebases are demo fixtures. Product names, book titles, and member names are invented. Do not replace them with data from a real company.

## How to run

Requires Node.js 22.

```bash
npm install
npm test
npm run dev
```

Open [http://127.0.0.1:43127](http://127.0.0.1:43127).

Production build:

```bash
npm run build
npm start
```

Regenerate the checked-in sample packs:

```bash
npm run sample
```

Optional model rewrite, in `.env.local` (see `.env.example`). Leave every key empty to keep template mode.

OpenAI (default when a shared `LLM_API_KEY` is set and `LLM_PROVIDER` is unset):

```bash
LLM_PROVIDER=openai
LLM_API_KEY=your-openai-key
# or OPENAI_API_KEY=your-openai-key
```

Grok (xAI), OpenAI-compatible endpoint `https://api.x.ai/v1`:

```bash
LLM_PROVIDER=grok
LLM_API_KEY=your-xai-key
# or XAI_API_KEY=your-xai-key
```

Claude (Anthropic Messages API):

```bash
LLM_PROVIDER=claude
LLM_API_KEY=your-anthropic-key
# or ANTHROPIC_API_KEY=your-anthropic-key
```

`LLM_BASE_URL` and `LLM_MODEL` override the provider defaults when you need a proxy or a different model. Do not commit `.env.local`.

On the page: choose Narmada Mart, leave seed 42 and four tasks, choose Generate and validate. The strip should show reference 4/4, mutants 4/4, four families, and a matching repeat hash. Open a task and run the reference, then the broken solution. Switch to Pune Central Library and generate again.

The evaluator-pack download is the full batch, including hidden tests and the reference. The model-pack download is prompts and public tests only.

## Sample outputs

`npm run sample` wrote these for seed 42. Both batches: 4 of 4 reference solutions passed, 4 of 4 mutants failed, 4 distinct families, repeat hash matched.

- [samples/summary.json](samples/summary.json)
- [samples/narmada-mart-seed-42.json](samples/narmada-mart-seed-42.json)
- [samples/pune-library-seed-42.json](samples/pune-library-seed-42.json)

Those counts describe that run. They are not a general accuracy figure, and no coding model was scored to produce them.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE). Copyright (c) 2026 Ramesh Choudhary.
