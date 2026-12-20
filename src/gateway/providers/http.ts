import { ProviderError } from "./provider.js";

export async function postJson(
  url: string,
  body: object,
  timeout: number,
  headers: Record<string, string> = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new ProviderError(503, "Provider unavailable or timed out", true);
  }
  if (!response.ok) {
    throw new ProviderError(
      response.status,
      "Provider request failed",
      response.status >= 500,
    );
  }
  try {
    return await response.json();
  } catch {
    throw new ProviderError(502, "Provider returned invalid JSON", true);
  }
}

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ProviderError(502, "Provider returned an invalid response", true);
  }
  return value as Record<string, unknown>;
}

export function vectors(value: unknown, length: number): number[][] {
  if (
    !Array.isArray(value) ||
    value.length !== length ||
    value.some(
      (v) =>
        !Array.isArray(v) ||
        v.length === 0 ||
        v.length !== value[0]?.length ||
        v.some((n: unknown) => typeof n !== "number" || !Number.isFinite(n)),
    )
  ) {
    throw new ProviderError(502, "Provider returned invalid embeddings", true);
  }
  return value as number[][];
}
