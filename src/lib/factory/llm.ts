import type { LlmNote } from "./types";

const TEMPLATE_NOTE =
  "LLM_API_KEY is unset. Prompts are rendered from the task spec, and no model was called.";

export function llmConfigured(): boolean {
  return Boolean(process.env.LLM_API_KEY?.trim());
}

export async function rewritePrompt(
  prompt: string,
  checks: string[],
): Promise<LlmNote & { prompt: string }> {
  const key = process.env.LLM_API_KEY?.trim();
  if (!key) {
    return { prompt, mode: "template", model: null, note: TEMPLATE_NOTE };
  }
  const base = (process.env.LLM_BASE_URL?.trim() || "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  );
  const model = process.env.LLM_MODEL?.trim() || "gpt-4o-mini";
  try {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You edit a coding-task prompt for clarity. Do not add, drop, or change any rule. Keep every requirement line that starts with R and a number exactly as written. Keep every fenced code block exactly as written. Return only the prompt.",
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      const text = (await response.text()).slice(0, 180);
      return {
        prompt,
        mode: "template",
        model,
        note: `The model request failed (${response.status}). The template prompt was kept. ${text}`,
      };
    }
    const data = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const next = data.choices?.[0]?.message?.content;
    if (typeof next !== "string" || !next.trim()) {
      return {
        prompt,
        mode: "template",
        model,
        note: "The model returned an empty prompt. The template was kept.",
      };
    }
    const missing = checks.filter((check) => !next.includes(check));
    if (missing.length > 0) {
      return {
        prompt,
        mode: "template",
        model,
        note: `The rewrite dropped required text (${missing.slice(0, 3).join(" | ")}). The template was kept.`,
      };
    }
    return {
      prompt: next.trim(),
      mode: "llm",
      model,
      note: "Prompt wording was rewritten. The tests and reference solution still come from the spec, not from the model.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    return {
      prompt,
      mode: "template",
      model,
      note: `The model call did not complete (${message}). The template was kept.`,
    };
  }
}
