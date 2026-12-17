export const redact = (text: string) => text.replace(/\b(Bearer\s+|(?:api[_-]?key|token|password|secret)\s*[:=]\s*)\S+/gi, "$1[redacted]")
  .replace(/\b(?:sk-|ghp_|github_pat_)[\w-]{12,}/g, "[redacted]");
