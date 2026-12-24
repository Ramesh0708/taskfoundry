import assert from "node:assert/strict";
import test from "node:test";
import { llmConfigured, resolveLlmSettings, rewritePrompt } from "../src/lib/factory/llm";

const ENV_KEYS = [
  "LLM_API_KEY",
  "LLM_PROVIDER",
  "LLM_BASE_URL",
  "LLM_MODEL",
  "OPENAI_API_KEY",
  "XAI_API_KEY",
  "ANTHROPIC_API_KEY",
] as const;

const PROMPT = "Export quoteDiscount.\nR1. Keep this line.\n```js\nconst x = 1;\n```";
const CHECKS = ["quoteDiscount", "R1. Keep this line.", "```js\nconst x = 1;\n```"];

function snapshotEnv(): Record<string, string | undefined> {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
}

function restoreEnv(previous: Record<string, string | undefined>) {
  for (const key of ENV_KEYS) {
    const value = previous[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearLlmEnv() {
  for (const key of ENV_KEYS) delete process.env[key];
}

async function withLlmEnv(run: () => Promise<void> | void) {
  const previous = snapshotEnv();
  const originalFetch = globalThis.fetch;
  clearLlmEnv();
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(previous);
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("no model key stays on the template and does not call fetch", async () => {
  await withLlmEnv(async () => {
    let called = false;
    globalThis.fetch = async () => {
      called = true;
      return jsonResponse({});
    };
    assert.equal(llmConfigured(), false);
    assert.equal(resolveLlmSettings(), null);
    const result = await rewritePrompt(PROMPT, CHECKS);
    assert.equal(called, false);
    assert.equal(result.mode, "template");
    assert.equal(result.model, null);
    assert.equal(result.prompt, PROMPT);
    assert.match(result.note, /no model was called/i);
  });
});

test("LLM_API_KEY without a provider keeps the OpenAI default", async () => {
  await withLlmEnv(() => {
    process.env.LLM_API_KEY = "test-openai-key";
    const settings = resolveLlmSettings();
    assert.ok(settings && !("error" in settings));
    assert.equal(settings.provider, "openai");
    assert.equal(settings.baseUrl, "https://api.openai.com/v1");
    assert.equal(settings.model, "gpt-4o-mini");
    assert.equal(llmConfigured(), true);
  });
});

test("Grok defaults to the xAI OpenAI-compatible endpoint", async () => {
  await withLlmEnv(() => {
    process.env.LLM_PROVIDER = "grok";
    process.env.XAI_API_KEY = "test-xai-key";
    const settings = resolveLlmSettings();
    assert.ok(settings && !("error" in settings));
    assert.equal(settings.provider, "grok");
    assert.equal(settings.baseUrl, "https://api.x.ai/v1");
    assert.equal(settings.model, "grok-4.7");
    assert.equal(settings.key, "test-xai-key");
  });
});

test("Claude defaults to the Anthropic Messages API", async () => {
  await withLlmEnv(() => {
    process.env.LLM_PROVIDER = "claude";
    process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
    const settings = resolveLlmSettings();
    assert.ok(settings && !("error" in settings));
    assert.equal(settings.provider, "claude");
    assert.equal(settings.baseUrl, "https://api.anthropic.com");
    assert.equal(settings.model, "claude-haiku-5-5");
  });
});

test("OpenAI rewrite posts chat completions and keeps required text", async () => {
  await withLlmEnv(async () => {
    process.env.LLM_API_KEY = "secret-openai-key";
    const rewritten = `${PROMPT}\nPlease implement the export.`;
    let capturedUrl = "";
    let capturedAuth = "";
    let capturedBody: { model?: string; temperature?: number } = {};
    globalThis.fetch = async (input, init) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get("Authorization") ?? "";
      capturedBody = JSON.parse(String(init?.body)) as typeof capturedBody;
      return jsonResponse({ choices: [{ message: { content: rewritten } }] });
    };
    const result = await rewritePrompt(PROMPT, CHECKS);
    assert.equal(capturedUrl, "https://api.openai.com/v1/chat/completions");
    assert.equal(capturedAuth, "Bearer secret-openai-key");
    assert.equal(capturedBody.model, "gpt-4o-mini");
    assert.equal(capturedBody.temperature, 0.2);
    assert.equal(result.mode, "llm");
    assert.equal(result.prompt, rewritten);
    assert.equal(result.model, "gpt-4o-mini");
  });
});

test("Grok rewrite uses xAI chat completions", async () => {
  await withLlmEnv(async () => {
    process.env.LLM_PROVIDER = "xai";
    process.env.LLM_API_KEY = "secret-xai-key";
    let capturedUrl = "";
    globalThis.fetch = async (input) => {
      capturedUrl = String(input);
      return jsonResponse({ choices: [{ message: { content: PROMPT } }] });
    };
    const result = await rewritePrompt(PROMPT, CHECKS);
    assert.equal(capturedUrl, "https://api.x.ai/v1/chat/completions");
    assert.equal(result.mode, "llm");
    assert.equal(result.model, "grok-4.7");
  });
});

test("Claude rewrite posts the Messages API and reads text blocks", async () => {
  await withLlmEnv(async () => {
    process.env.LLM_PROVIDER = "anthropic";
    process.env.ANTHROPIC_API_KEY = "secret-claude-key";
    let capturedUrl = "";
    let capturedKey = "";
    let capturedVersion = "";
    let capturedBody: {
      model?: string;
      max_tokens?: number;
      temperature?: number;
      system?: string;
    } = {};
    globalThis.fetch = async (input, init) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedKey = headers.get("x-api-key") ?? "";
      capturedVersion = headers.get("anthropic-version") ?? "";
      capturedBody = JSON.parse(String(init?.body)) as typeof capturedBody;
      return jsonResponse({
        content: [
          { type: "thinking", thinking: "" },
          { type: "text", text: PROMPT },
        ],
      });
    };
    const result = await rewritePrompt(PROMPT, CHECKS);
    assert.equal(capturedUrl, "https://api.anthropic.com/v1/messages");
    assert.equal(capturedKey, "secret-claude-key");
    assert.equal(capturedVersion, "2026-10-21");
    assert.equal(capturedBody.model, "claude-haiku-5-5");
    assert.equal(capturedBody.max_tokens, 8192);
    assert.equal(capturedBody.temperature, undefined);
    assert.match(capturedBody.system ?? "", /Keep every requirement line/);
    assert.equal(result.mode, "llm");
    assert.equal(result.prompt, PROMPT);
  });
});

test("a rewrite that drops a requirement keeps the template", async () => {
  await withLlmEnv(async () => {
    process.env.LLM_PROVIDER = "grok";
    process.env.LLM_API_KEY = "secret-xai-key";
    globalThis.fetch = async () =>
      jsonResponse({
        choices: [{ message: { content: "Export quoteDiscount.\nPlease write the function." } }],
      });
    const result = await rewritePrompt(PROMPT, CHECKS);
    assert.equal(result.mode, "template");
    assert.equal(result.prompt, PROMPT);
    assert.match(result.note, /dropped required text/);
  });
});

test("a failed model response keeps the template and redacts the API key", async () => {
  await withLlmEnv(async () => {
    process.env.LLM_API_KEY = "secret-openai-key";
    globalThis.fetch = async () =>
      new Response("upstream rejected secret-openai-key", { status: 401 });
    const result = await rewritePrompt(PROMPT, CHECKS);
    assert.equal(result.mode, "template");
    assert.equal(result.prompt, PROMPT);
    assert.match(result.note, /failed \(401\)/);
    assert.doesNotMatch(result.note, /secret-openai-key/);
    assert.match(result.note, /\[redacted\]/);
  });
});

test("an unknown provider keeps the template", async () => {
  await withLlmEnv(async () => {
    process.env.LLM_PROVIDER = "unknown-vendor";
    process.env.LLM_API_KEY = "secret-openai-key";
    let called = false;
    globalThis.fetch = async () => {
      called = true;
      return jsonResponse({});
    };
    const result = await rewritePrompt(PROMPT, CHECKS);
    assert.equal(called, false);
    assert.equal(llmConfigured(), false);
    assert.equal(result.mode, "template");
    assert.match(result.note, /LLM_PROVIDER must be openai, grok, or claude/);
  });
});

test("LLM_BASE_URL and LLM_MODEL override provider defaults", async () => {
  await withLlmEnv(async () => {
    process.env.LLM_PROVIDER = "openai";
    process.env.LLM_API_KEY = "secret-openai-key";
    process.env.LLM_BASE_URL = "https://example.test/v1/";
    process.env.LLM_MODEL = "custom-model";
    let capturedUrl = "";
    globalThis.fetch = async (input, init) => {
      capturedUrl = String(input);
      const body = JSON.parse(String(init?.body)) as { model?: string };
      assert.equal(body.model, "custom-model");
      return jsonResponse({ choices: [{ message: { content: PROMPT } }] });
    };
    const result = await rewritePrompt(PROMPT, CHECKS);
    assert.equal(capturedUrl, "https://example.test/v1/chat/completions");
    assert.equal(result.model, "custom-model");
  });
});
