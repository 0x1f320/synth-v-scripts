export type DialogStatus = "yes" | "no" | "cancel" | "ok" | "unknown";

export function normalizeDialogStatus(status: unknown): DialogStatus {
  if (status === undefined || status === null) {
    return "cancel";
  }
  if (status === true) {
    return "ok";
  }
  if (status === false) {
    return "cancel";
  }

  const text = String(status ?? "").toLowerCase();
  if (text === "yes" || text === "no" || text === "cancel" || text === "ok") {
    return text;
  }
  return "unknown";
}

export function dialogResultStatus(result: SVDialogResult | undefined): unknown {
  if (isRecord(result)) {
    return result.status;
  }
  return result;
}

export function dialogResultAnswers(result: SVDialogResult | undefined): {
  [name: string]: unknown;
} {
  const maybeResult = result as unknown;
  if (isRecord(maybeResult) && isRecord(maybeResult.answers)) {
    return maybeResult.answers;
  }
  if (isRecord(maybeResult)) {
    return maybeResult;
  }
  return {};
}

export function isRecord(value: unknown): value is { [name: string]: unknown } {
  return !!value && typeof value === "object";
}
