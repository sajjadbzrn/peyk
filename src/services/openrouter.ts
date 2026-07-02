import type { Message, ModelOption, StreamChunk, AppError } from "../types.ts";

const BASE_URL = "https://openrouter.ai/api/v1";

class OpenRouterError extends Error {
  code: string;
  status: number;

  constructor(err: AppError) {
    super(err.message);
    this.name = "OpenRouterError";
    this.code = err.code;
    this.status = err.status ?? 0;
  }
}

function buildHeaders(apiKey: string): HeadersInit {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "HTTP-Referer": window.location.origin,
    "X-Title": "Peyk Chat",
  };
}

export async function fetchModels(apiKey: string): Promise<ModelOption[]> {
  const response = await fetch(`${BASE_URL}/models`, {
    headers: buildHeaders(apiKey),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const err: AppError = {
      code: body?.error?.code ?? "UNKNOWN",
      message: body?.error?.message ?? `HTTP ${response.status}`,
      status: response.status,
    };
    throw new OpenRouterError(err);
  }

  const data = await response.json();
  return (data.data ?? [])
    .filter((m: { id: string }) => !m.id.includes(":")) // filter out weird variants
    .map((m: { id: string; name?: string; description?: string; pricing?: { prompt: number; completion: number }; context_length?: number }) => ({
      id: m.id,
      name: m.name ?? m.id,
      provider: m.id.split("/")[0] ?? "unknown",
      description: m.description,
      pricing: m.pricing,
      context_length: m.context_length,
    }));
}

export async function* streamChat(
  apiKey: string,
  model: string,
  messages: Message[],
  signal?: AbortSignal,
): AsyncGenerator<StreamChunk, void, unknown> {
  const apiMessages = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: buildHeaders(apiKey),
    signal,
    body: JSON.stringify({
      model,
      messages: apiMessages,
      stream: true,
    }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const err: AppError = {
      code: body?.error?.code ?? "UNKNOWN",
      message: body?.error?.message ?? `HTTP ${response.status}`,
      status: response.status,
    };

    // Provide helpful messages for common errors
    if (response.status === 401) {
      err.message = "Invalid API key. Please check your OpenRouter API key in Settings.";
    } else if (response.status === 402) {
      err.message = "Insufficient credits. Please top up your OpenRouter account.";
    } else if (response.status === 429) {
      err.message = "Rate limited. Please wait a moment and try again.";
    }

    yield { content: "", done: true, error: err.message };
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    yield { content: "", done: true, error: "No response body received." };
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data: ")) continue;

        const data = trimmed.slice(6);
        if (data === "[DONE]") {
          yield { content: "", done: true };
          return;
        }

        try {
          const parsed = JSON.parse(data);

          // Check for mid-stream errors
          if (parsed.error) {
            yield {
              content: "",
              done: true,
              error: parsed.error.message ?? "An error occurred during streaming.",
            };
            return;
          }

          const choice = parsed.choices?.[0];
          if (choice?.finish_reason === "error") {
            yield {
              content: "",
              done: true,
              error: parsed.error?.message ?? "Model encountered an error.",
            };
            return;
          }

          const delta = choice?.delta?.content ?? "";
          if (delta) {
            yield { content: delta, done: false };
          }

          if (choice?.finish_reason === "stop" || choice?.finish_reason === "length") {
            yield { content: "", done: true };
            return;
          }
        } catch {
          // Skip malformed JSON chunks
          continue;
        }
      }
    }

    // If stream ended without [DONE] or finish_reason, still mark done
    yield { content: "", done: true };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      yield { content: "", done: true };
      return;
    }
    yield {
      content: "",
      done: true,
      error: err instanceof Error ? err.message : "Stream connection lost.",
    };
  } finally {
    reader.releaseLock();
  }
}
