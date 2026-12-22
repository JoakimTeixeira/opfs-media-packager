const EXPORT_DEADLINE_MS = 90_000;

/** Stops waiting when an export is cancelled, including unresponsive browser messages. */
export function awaitExportWithSignal<Value>(
  operation: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void =>
      reject(new DOMException("Download cancelled", "AbortError"));

    if (signal.aborted) {
      onAbort();
    }

    if (!signal.aborted) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    operation.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", onAbort);
    });
  });
}

/** Bounds one export attempt and propagates cancellation to its browser requests. */
export async function withExportDeadline<Value>(
  signal: AbortSignal,
  operation: (attemptSignal: AbortSignal) => Promise<Value>,
): Promise<Value> {
  if (signal.aborted) {
    throw new DOMException("Download cancelled", "AbortError");
  }

  const controller = new AbortController();
  const state = { timedOut: false };
  const onAbort = (): void => controller.abort();

  const timer = setTimeout(() => {
    state.timedOut = true;
    controller.abort();
  }, EXPORT_DEADLINE_MS);

  signal.addEventListener("abort", onAbort, { once: true });

  try {
    return await awaitExportWithSignal(
      operation(controller.signal),
      controller.signal,
    );
  } catch (error) {
    if (state.timedOut) {
      throw new Error("Diagram export timed out.");
    }

    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}
