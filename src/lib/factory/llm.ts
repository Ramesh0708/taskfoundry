import type { LlmNote } from "./types";

export type LlmProvider = "openai" | "grok" | "claude";

type ProviderDefaults = {
  baseUrl: string;
  model: string;
  keyEnv: "OPENAI_API_KEY" | "XAI_API_KEY" | "ANTHROPIC_API_KEY";
};

const PROVIDERS: Record<LlmProvider, ProviderDefaults> = {
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    keyEnv: "OPENAI_API_KEY",
  },
  grok: {
    baseUrl: "https://api.x.ai/v1",
    model: "grok-4.7",
    keyEnv: "XAI_API_KEY",
  },
  claude: {
    baseUrl: "https://api.anthropic.com",
    model: "claude-haiku-5-5",
    keyEnv: "ANTHROPIC_API_KEY",
  },
};

const SYSTEM_PROMPT =
  "You edit a coding-task prompt for clarity. Do not add, drop, or change any rule. Keep every requirement line that starts with R and a number exactly as written. Keep every fenced code block exactly as written. Return only the prompt.";

const TEMPLATE_NOTE =
  "No model API key is set. Prompts are rendered from the task spec, and no model was called.";

const ANTHROPIC_VERSION = "2026-10-21";
const CLAUDE_MAX_TOKENS = 8192;

export type LlmSettings = {
  provider: LlmProvider;
  key: string;
  baseUrl: string;
  model: string;
};

function trimEnv(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function parseProvider(value: string): LlmProvider | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === "openai") return "openai";
  if (normalized === "grok" || normalized === "xai") return "grok";
  if (normalized === "claude" || normalized === "anthropic") return "claude";
  return null;
}

function inferProvider(): LlmProvider | { error: string } {
  const requested = trimEnv("LLM_PROVIDER");
  if (requested) {
    const parsed = parseProvider(requested);
    if (!parsed) {
      return { error: "LLM_PROVIDER must be openai, grok, or claude." };
    }
    return parsed;
  }
  if (trimEnv("LLM_API_KEY") || trimEnv("OPENAI_API_KEY")) return "openai";
  if (trimEnv("XAI_API_KEY")) return "grok";
  if (trimEnv("ANTHROPIC_API_KEY")) return "claude";
  return "openai";
}

function keyFor(provider: LlmProvider): string {
  return trimEnv("LLM_API_KEY") || trimEnv(PROVIDERS[provider].keyEnv);
}

function stripSlash(url: string): string {
  return url.replace(/\/$/, "");
}

export function resolveLlmSettings(): LlmSettings | { error: string } | null {
  const inferred = inferProvider();
  if (typeof inferred !== "string") return inferred;
  const key = keyFor(inferred);
  if (!key) return null;
  const defaults = PROVIDERS[inferred];
  return {
    provider: inferred,
    key,
    baseUrl: stripSlash(trimEnv("LLM_BASE_URL") || defaults.baseUrl),
    model: trimEnv("LLM_MODEL") || defaults.model,
  };
}

export function llmConfigured(): boolean {
  const settings = resolveLlmSettings();
  return settings !== null && !("error" in settings);
}

function redact(text: string, key: string): string {
  if (!key) return text;
  return text.split(key).join("[redacted]");
}

function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl}/chat/completions`;
}

function claudeMessagesUrl(baseUrl: string): string {
  if (baseUrl.endsWith("/v1")) return `${baseUrl}/messages`;
  return `${baseUrl}/v1/messages`;
}

function textFromOpenAiContent(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const text = content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
        return part.text;
      }
      return "";
    })
    .join("");
  return text;
}

function textFromClaudeContent(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const text = content
    .map((block) => {
      if (
        block &&
        typeof block === "object" &&
        "type" in block &&
        block.type === "text" &&
        "text" in block &&
        typeof block.text === "string"
      ) {
        return block.text;
      }
      return "";
    })
    .join("");
  return text;
}

function keepTemplate(
  prompt: string,
  model: string | null,
  note: string,
): LlmNote & { prompt: string } {
  return { prompt, mode: "template", model, note };
}

function acceptRewrite(
  original: string,
  next: string,
  checks: string[],
  model: string,
): LlmNote & { prompt: string } {
  const trimmed = next.trim();
  if (!trimmed) {
    return keepTemplate(original, model, "The model returned an empty prompt. The template was kept.");
  }
  const missing = checks.filter((check) => !trimmed.includes(check));
  if (missing.length > 0) {
    return keepTemplate(
      original,
      model,
      `The rewrite dropped required text (${missing.slice(0, 3).join(" | ")}). The template was kept.`,
    );
  }
  return {
    prompt: trimmed,
    mode: "llm",
    model,
    note: "Prompt wording was rewritten. The tests and reference solution still come from the spec, not from the model.",
  };
}

async function readFailure(response: Response, key: string): Promise<string> {
  const text = redact((await response.text()).slice(0, 180), key);
  return `The model request failed (${response.status}). The template prompt was kept. ${text}`;
}

async function rewriteWithChatCompletions(
  settings: LlmSettings,
  prompt: string,
  checks: string[],
): Promise<LlmNote & { prompt: string }> {
  const response = await fetch(chatCompletionsUrl(settings.baseUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: settings.model,
      temperature: 0.2,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    return keepTemplate(prompt, settings.model, await readFailure(response, settings.key));
  }
  const data = (await response.json()) as {
    choices?: { message?: { content?: unknown } }[];
  };
  const next = textFromOpenAiContent(data.choices?.[0]?.message?.content);
  if (typeof next !== "string") {
    return keepTemplate(prompt, settings.model, "The model returned an empty prompt. The template was kept.");
  }
  return acceptRewrite(prompt, next, checks, settings.model);
}

async function rewriteWithClaude(
  settings: LlmSettings,
  prompt: string,
  checks: string[],
): Promise<LlmNote & { prompt: string }> {
  const response = await fetch(claudeMessagesUrl(settings.baseUrl), {
    method: "POST",
    headers: {
      "x-api-key": settings.key,
      "anthropic-version": ANTHROPIC_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: settings.model,
      max_tokens: CLAUDE_MAX_TOKENS,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: prompt }],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    return keepTemplate(prompt, settings.model, await readFailure(response, settings.key));
  }
  const data = (await response.json()) as { content?: unknown };
  const next = textFromClaudeContent(data.content);
  if (typeof next !== "string") {
    return keepTemplate(prompt, settings.model, "The model returned an empty prompt. The template was kept.");
  }
  return acceptRewrite(prompt, next, checks, settings.model);
}

export async function rewritePrompt(
  prompt: string,
  checks: string[],
): Promise<LlmNote & { prompt: string }> {
  const settings = resolveLlmSettings();
  if (!settings) {
    return keepTemplate(prompt, null, TEMPLATE_NOTE);
  }
  if ("error" in settings) {
    return keepTemplate(prompt, null, `${settings.error} The template prompt was kept.`);
  }
  try {
    if (settings.provider === "claude") {
      return await rewriteWithClaude(settings, prompt, checks);
    }
    return await rewriteWithChatCompletions(settings, prompt, checks);
  } catch (error) {
    const message = redact(error instanceof Error ? error.message : "unknown error", settings.key);
    return keepTemplate(
      prompt,
      settings.model,
      `The model call did not complete (${message}). The template was kept.`,
    );
  }
}
