import { CANONICAL_ORDER } from "./roles.js";
import type { Config } from "./types.js";

export interface Selection {
  /** roles to run, in canonical order */
  roles: string[];
  /** why each role was chosen (and what was cut) */
  reasons: string[];
  /** roles that matched but did not fit within auto.maxRoles */
  dropped: string[];
}

const QUESTION_START =
  /^\s*(explain|what|where|why|how does|how do|how is|how are|how can|describe|summari[sz]e|list|show me|tell me|is|are|can|could|does|do|should|who|which|when)\b/i;
const CHANGE_VERB = /\b(add|fix|implement|create|write|change|update|remove|refactor|migrate|build|make)\b/i;
const POLITE_REQUEST = /^\s*(please\b|(can|could|would|will) you\b)/i;
const THAI_QUESTION = ["อธิบาย", "อะไร", "ทำไม", "อย่างไร", "ยังไง", "ไหม", "หรือไม่"];
const THAI_CHANGE = ["เพิ่ม", "แก้", "สร้าง", "เขียน", "ลบ", "เปลี่ยน", "ปรับ", "ทำให้", "อัปเดต", "รีแฟกเตอร์"];

/** A prompt that asks for information, not for an edit. A polite request to change something is not a question. */
function isQuestion(prompt: string): boolean {
  const p = prompt.trim();
  if (POLITE_REQUEST.test(p) && CHANGE_VERB.test(p)) return false;
  if (/[?？]\s*$/.test(p)) return true;
  if (QUESTION_START.test(p) && !CHANGE_VERB.test(p)) return true;
  return THAI_QUESTION.some((w) => p.includes(w)) && !THAI_CHANGE.some((w) => p.includes(w));
}
const LONG_PROMPT_CHARS = 400;

const DEFAULT_KEYWORDS: Record<string, string[]> = {
  tester: ["test", "bug", "fix", "regression", "feature", "implement"],
  reviewer: ["refactor", "migrate", "implement", "feature"],
  security: ["auth", "login", "token", "password", "secret", "crypto", "sql", "upload", "permission", "payment"],
  architecture: ["architecture", "design the", "module", "boundary", "api design", "migrate"],
  designer: ["ui", "ux", "screen", "layout", "mockup", "wireframe", "diagram", "logo"],
};

/** When the cap cuts roles, keep these first. */
const PRIORITY = ["developer", "security", "tester", "reviewer", "architecture", "designer"];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word match that also accepts common endings: tests, fixing, migrated, boundaries. */
export function hasWord(text: string, word: string): boolean {
  const parts = word.trim().split(/\s+/).map(escape);
  const last = parts[parts.length - 1];
  const head = parts.slice(0, -1);
  const forms = [`${last}(?:s|es|ed|d|ing)?`];
  if (/e$/i.test(word)) forms.push(`${last.slice(0, -1)}ing`);
  if (/y$/i.test(word)) forms.push(`${last.slice(0, -1)}ies`);
  const pattern = [...head, `(?:${forms.join("|")})`].join("\\s+");
  return new RegExp(`(?<![A-Za-z0-9_])${pattern}(?![A-Za-z0-9_])`, "i").test(text);
}

const NO_ART = /\b(?:without|avoid|do not|don't|no)\b.{0,30}\b(?:images?|logos?|photos?|icons?|artwork|illustrations?)\b|(?:ไม่ต้อง|ห้าม|อย่า).{0,18}(?:รูป|ภาพ|โลโก้|ไอคอน)/i;
const IMAGE_CODE = /\b(?:docker|container|disk|machine) images?\b|\bimages? (?:upload|loader|cache|processing|api|component|pipeline|gallery)\b|(?:อัปโหลด|อัพโหลด|จัดการ)(?:รูป|ภาพ)|(?<!วาด)รูปแบบ/i;
const ART_EN = /\b(?:draw|redraw|generate|make|create|design|illustrate|paint|edit|retouch|crop|resize|render)\b.{0,64}\b(?:images?|logos?|icons?|illustrations?|photos?|pictures?|banners?|posters?|infographics?|mockups?|wireframes?|thumbnails?|avatars?|artwork|sprites?|wallpapers?)\b/i;
const ART_TH = /(?:สร้าง|วาด|ออกแบบ|ทำ(?!ไม)|เจน|แต่ง|แก้(?:ไข)?|ปรับ|ตัดต่อ|รีทัช|เปลี่ยน).{0,16}(?:รูป|ภาพ|โลโก้|ไอคอน|แบนเนอร์|โปสเตอร์|อินโฟกราฟิก|ปกหนังสือ|logo|banner)/i;
const REMOVE_BG = /ลบพื้นหลัง|ตัดพื้นหลัง|remove (?:the )?background (?:of|from) (?:this |the )?(?:photo|image)/i;
const INTEGRATION = /\b(?:implement|integrate|embed|code|html|css|react|tests?|api|(?:add|put|use|place) (?:it|them|the (?:logo|image)) (?:in|on|to)|(?:build|create|update|edit) (?:a |the )?(?:website|landing page|login page|component))\b|(?:เขียนโค้ด|ทำเว็บ|สร้างเว็บ|ลงเว็บ|ใส่ใน|นำไปใช้ใน|เขียนเทสต์|แก้โค้ด|(?:สร้าง|แก้|ปรับ|พัฒนา)หน้าเว็บ)/i;

/** Explicit artwork requests outrank generic keyword matches, even in polite questions. */
export function artworkIntent(prompt: string): "art" | "mixed" | undefined {
  const p = prompt.trim();
  if (IMAGE_CODE.test(p) || NO_ART.test(p)) return;
  if (/^(?:how|what|why|explain|describe)\b|^(?:ทำไม|อธิบาย|วิธี)/i.test(p)) return;
  if (!ART_EN.test(p) && !ART_TH.test(p) && !REMOVE_BG.test(p)) return;
  return INTEGRATION.test(p) ? "mixed" : "art";
}

/** Picks roles from the prompt with plain keyword rules; never calls a model. */
export function selectRoles(config: Config, prompt: string): Selection {
  const art = config.roles.designer?.needs.includes("image") && artworkIntent(prompt);
  if (art === "art") return { roles: ["designer"], reasons: ["designer: image creation or editing on Codex"], dropped: [] };
  if (!art && isQuestion(prompt)) {
    return { roles: [], reasons: ["question or explanation with no change intent: no roles, run as a plain call"], dropped: [] };
  }

  const exists = (role: string) => Object.hasOwn(config.roles, role);
  const picked = new Map<string, string>();
  if (exists("developer")) picked.set("developer", "developer: every change task");

  for (const [role, defaults] of Object.entries(DEFAULT_KEYWORDS)) {
    if (!exists(role) || (role === "designer" && NO_ART.test(prompt))) continue;
    const words = [...defaults, ...(config.auto.keywords?.[role] ?? [])];
    const hit = words.find((w) => hasWord(prompt, w));
    if (hit) picked.set(role, `${role}: matched "${hit}"`);
    else if (role === "reviewer" && prompt.length > LONG_PROMPT_CHARS) picked.set(role, "reviewer: long prompt");
  }

  // Roles the user added (or developer) can carry their own words under auto.keywords.
  for (const [role, words] of Object.entries(config.auto.keywords ?? {})) {
    if (role === "developer" || Object.hasOwn(DEFAULT_KEYWORDS, role) || !exists(role)) continue;
    const hit = words.find((w) => hasWord(prompt, w));
    if (hit) picked.set(role, `${role}: matched "${hit}"`);
  }

  const rank = (list: string[], r: string) => (list.includes(r) ? list.indexOf(r) : list.length);
  if (art) picked.set("designer", "designer: requested visual assets before implementation");
  const priority = art ? ["designer", ...PRIORITY.filter(role => role !== "designer")] : PRIORITY;
  const byPriority = [...picked.keys()].sort((a, b) => rank(priority, a) - rank(priority, b));
  const kept = byPriority.slice(0, config.auto.maxRoles);
  const dropped = byPriority.slice(config.auto.maxRoles);
  const roles = kept.sort((a, b) => rank(CANONICAL_ORDER, a) - rank(CANONICAL_ORDER, b));

  const reasons = roles.map((r) => picked.get(r) as string);
  if (dropped.length > 0) {
    reasons.push(`not run because of the limit of ${config.auto.maxRoles} roles: ${dropped.join(", ")}`);
  }
  return { roles, reasons, dropped };
}
