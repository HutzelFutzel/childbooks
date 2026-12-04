/**
 * Shared request helpers for provider adapters: perform a fetch via the
 * platform HTTP layer and normalize failures into ProviderError.
 */
import type { ProviderId } from "../config/options";
import { isBillingRefusal, kindFromStatus, ProviderError } from "../errors";
import { providerHttp } from "./httpContext";

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

/**
 * A request that ran out of time rather than failing.
 *
 * `AbortSignal.timeout()` aborts with a `TimeoutError`, NOT an `AbortError` —
 * the spec keeps them apart precisely so a deadline can be told from a cancel,
 * and Node ≥20 rejects `fetch` with that reason verbatim. Classifying it as a
 * generic network failure made it retryable, so a text call that hung for its
 * full 210s budget was immediately started again and the enclosing 300s
 * function was killed mid-retry — five minutes of waiting for "Network request
 * failed". Some runtimes still re-wrap the reason, so match the message too.
 */
function isTimeout(err: unknown): boolean {
  if (err instanceof DOMException && err.name === "TimeoutError") return true;
  if (err instanceof Error && err.name === "TimeoutError") return true;
  return err instanceof Error && /timed?\s*out/i.test(err.message);
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
}

function extractMessage(body: string): string | undefined {
  if (!body) return undefined;
  try {
    const json = JSON.parse(body);
    return (
      json?.error?.message ??
      json?.error?.[0]?.message ??
      json?.message ??
      undefined
    );
  } catch {
    return body.slice(0, 300);
  }
}

/** Send a provider request; a failure of any kind comes back as a {@link ProviderError}. */
async function send(provider: ProviderId, url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await providerHttp().fetch(url, init);
  } catch (err) {
    throw transportError(provider, err);
  }

  if (!res.ok) {
    const body = await safeText(res);
    const message = extractMessage(body);
    throw new ProviderError(
      message || `${provider} request failed with status ${res.status}`,
      {
        kind: isBillingRefusal(body) ? "billing" : kindFromStatus(res.status),
        provider,
        status: res.status,
        details: body,
      },
    );
  }
  return res;
}

/** A fetch that threw: an abort, a deadline, or the network. */
function transportError(provider: ProviderId, err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (isAbort(err)) {
    return new ProviderError("Request aborted", { kind: "aborted", provider, cause: err });
  }
  if (isTimeout(err)) {
    return new ProviderError(`The ${provider} request timed out`, {
      kind: "timeout",
      provider,
      cause: err,
    });
  }
  return new ProviderError("Network request failed", {
    kind: "transient",
    provider,
    cause: err,
  });
}

export async function requestJson<T>(
  provider: ProviderId,
  url: string,
  init: RequestInit,
): Promise<T> {
  const res = await send(provider, url, init);
  try {
    return (await res.json()) as T;
  } catch (err) {
    throw new ProviderError("Failed to parse provider response", {
      kind: "parse",
      provider,
      cause: err,
    });
  }
}

/**
 * The `data:` payloads of a server-sent-events response, in order, as they
 * arrive. Both OpenAI (`stream: true`) and Gemini (`alt=sse`) stream this way.
 * A `[DONE]` sentinel ends the stream. A connection that breaks mid-way throws
 * the same {@link ProviderError} a failed request would.
 */
export async function* requestEvents(
  provider: ProviderId,
  url: string,
  init: RequestInit,
): AsyncGenerator<string> {
  const res = await send(provider, url, init);
  if (!res.body) throw new ProviderError("The stream had no body", { kind: "parse", provider });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let data: string[] = [];
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (err) {
        throw transportError(provider, err);
      }
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      // An event ends at a blank line; its `data:` lines join with newlines.
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        if (line === "") {
          if (data.length > 0) {
            const payload = data.join("\n");
            data = [];
            if (payload.trim() === "[DONE]") return;
            yield payload;
          }
        } else if (line.startsWith("data:")) {
          data.push(line.slice(5).replace(/^ /, ""));
        }
      }
      if (chunk.done) {
        const rest = buffer.replace(/\r$/, "");
        if (rest.startsWith("data:")) data.push(rest.slice(5).replace(/^ /, ""));
        if (data.length > 0 && data.join("\n").trim() !== "[DONE]") yield data.join("\n");
        return;
      }
    }
  } finally {
    // Leaving early (the caller stopped, or threw) must not leave the connection open.
    void reader.cancel().catch(() => {});
  }
}
