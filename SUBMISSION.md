# Hack2skill submission text

Paste the sections below into the participant dashboard. Edit only if you change the project before you submit.

The public event page is https://hack2skill.com/event/innodata. The logged-in submission form could not be opened from this workspace, so custom questions on that form may differ from the defaults below. Read the Submissions tab before you paste.

## Title

Taskfoundry: coding tasks from a codebase, with tests that run

## Summary

Taskfoundry is a Coding Task Factory. It reads a small existing JavaScript codebase and emits feature tasks: a requirement list, a reference solution, and automated tests, all from the same seeded spec. Each task is checked by running the reference with `node --test` (it must pass) and a one-flag broken copy (it must fail). The same seed compiles to the same spec hash. Two fictional codebases are included: Narmada Mart, a grocery checkout priced in paise, and Pune Central Library, a lending desk. No model key is required. If `LLM_API_KEY` is set, a model may rewrite prompt wording only, and a rewrite that drops a rule is discarded.

## Features

- Analyzes real exports with the TypeScript compiler and only offers task families that fit the codebase.
- Eight families: discount codes, shipping waiver, loyalty redemption, GST split, late fines, borrow limits, reservation holds, membership freeze.
- Requirements, reference module, and expected test values come from one spec.
- Each test file calls a function that already exists in the fixture.
- Reference must pass. A mutant that drops one rule must fail.
- Repeat compile hash, plus a check that the next seed changes parameters.
- Downloads: an evaluator pack (hidden tests and reference) and a model pack (prompt and public tests).
- Paste a module and run it against the hidden tests.
- Optional OpenAI-compatible prompt rewrite behind `LLM_API_KEY`, with a no-key fallback.

## Tech stack

Next.js 15, React 19, TypeScript, Tailwind CSS, shadcn/ui, Node.js test runner. Optional LLM via `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL`.

## Problem statement

Coding Task Factory

## Idea (if the form asks for a brief)

Judges need coding tasks that are solvable and gradeable, not one hand-written example. Taskfoundry treats the task spec as the source of truth: the prompt, the reference solution, and the tests are compiled from it, then executed. A task is kept only when the reference passes and a known-bad solution fails. Running the factory again with the same seed reproduces the spec.

## USP (if the form asks)

The tests are not written by the model and then trusted. Expected outputs are computed by an oracle, the reference is a separate JavaScript module, and both are executed. Variation is a change of rules and parameters across families, and reliability is a repeated hash plus a mutant that must fail.

## What a person still has to supply

The event FAQ says to submit, via the participant dashboard: a working solution, source code, setup instructions, sample outputs, validation evidence, and a short technical explanation. This repo contains the solution, setup (`README.md`), sample outputs (`samples/`), and validation evidence (the sample JSON and `npm test`).

Hack2skill’s own product guide says that if an organizer does not add custom questions, the form defaults to: (1) choose the challenge, (2) brief about the idea, (3) tech stack, (4) USP, (5) a link to a PPT or PDF. This event may have replaced those. Confirm on the Submissions tab.

These items are not in the repo. You need to add them yourself:

1. **Hack2skill registration** as Ramesh Choudhary: account, email, phone, and any city, college, or organization fields the form asks for. Team size on the event is 1–4; this entry is solo.
2. **Problem statement selection:** Coding Task Factory.
3. **The paste-in fields** above (title, summary, features, tech stack, idea, USP), adjusted if the form’s labels differ.
4. **Source URL judges can open:** https://github.com/Ramesh0708/taskfoundry. Setup instructions are the README.
5. **Deployed URL,** if the form has a link field. Nothing has been deployed. Locally: `npm install`, `npm test`, `npm run dev`, then http://127.0.0.1:43127 . `npm run build` and `npm start` serve the production build on the same port.
6. **Demo video.** Record the page: Narmada Mart, seed 42, Generate and validate, open a task, Run reference (passes), Run broken solution (fails), then switch to Pune Central Library and generate again. The form was not visible here, so the required length and host (YouTube, Drive, upload) are whatever the dashboard says.
7. **Slide deck (PPT or PDF),** if the form has a presentation field. One was not created.
8. **Any photo, ID, GitHub profile, or social link** the form marks required.
9. **Optional model key** only if you want the rewrite checkbox to call an API during a live demo. The checked-in samples did not use one.

Deadline printed on the event page: **6 December 2026, 11:59 PM IST**. A working note for this prototype said 11:55 PM IST. Follow the dashboard countdown.

If shortlisted, the grand finale is in New Delhi on 20 December 2026. Travel and the finalist mentor session (15 December 2026) are outside this repo.
