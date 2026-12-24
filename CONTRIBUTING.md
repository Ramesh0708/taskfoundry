# Contributing

Thanks for helping with Taskfoundry. This is a Next.js prototype that generates coding tasks from a small fixture codebase.

## Setup

Requires Node.js 22.

```bash
npm install
```

Copy `.env.example` to `.env.local` only if you want the optional prompt rewrite. Leave every key empty to stay in template mode. Never commit `.env.local` or paste API keys into issues or pull requests.

## Checks

Run these before you open a pull request:

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

`npm test` covers the factory, oracles, repeatability, and the optional model rewrite. `npm run sample` regenerates the checked-in seed-42 packs; only run it when those samples should change.

## Pull requests

1. Branch from `main`.
2. Keep the change focused. Tests and the reference solution must still come from the task spec, not from a model.
3. If you touch the rewrite path, keep template mode as the default when no API key is set, and keep the requirement-preservation check.
4. Fill in the pull request template, including the commands you ran and their results.

## License

By contributing, you agree that your contributions are licensed under the MIT License in `LICENSE`.
