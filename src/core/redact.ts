/** Best effort only. A local history file must still be treated as private. */
export function redact(text: string): string {
  return text
    .replace(/(\bBearer\s+)\S+/gi, "$1[redacted]")
    .replace(/(\b(?:[\w-]+_)?(?:api[_-]?key|token|password|secret)["']?\s*[:=]\s*)("(?:[^"\\]|\\.)*"|'[^']*'|[^\s,}]+)/gi,
      (_, key: string, value: string) => key + (value.startsWith('"') ? '"[redacted]"' : "[redacted]"))
    .replace(/\b(?:sk-|ghp_|github_pat_)[\w-]{12,}/g, "[redacted]");
}
