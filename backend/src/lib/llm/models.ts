import type { Provider } from "./types";

// ---------------------------------------------------------------------------
// Canonical model IDs
// ---------------------------------------------------------------------------
// Main-chat tier (top-end) — user picks one of these per message.
export const CLAUDE_MAIN_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"] as const;
export const GEMINI_MAIN_MODELS = [
    "gemini-3.1-pro-preview",
    "gemini-3.8-flash",
] as const;

// Mid-tier (used for tabular review) — user picks one in account settings.
export const CLAUDE_MID_MODELS = ["claude-sonnet-5-5"] as const;
export const GEMINI_MID_MODELS = ["gemini-3.8-flash"] as const;

// Low-tier (used for title generation, lightweight extractions) — user picks
// one in account settings.
export const CLAUDE_LOW_MODELS = ["claude-haiku-5-5"] as const;
export const GEMINI_LOW_MODELS = ["gemini-3.5-flash-lite"] as const;

export const DEFAULT_MAIN_MODEL = "gemini-3.8-flash";
export const DEFAULT_TITLE_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_TABULAR_MODEL = "gemini-3.8-flash";

// Saved choices outlive the list: old ids go to their successor. Keep in step
// with LEGACY_MODEL_IDS in frontend/src/app/components/assistant/ModelToggle.tsx.
const LEGACY_MODEL_IDS: Record<string, string> = {
    "claude-opus-4-7": "claude-opus-5-5",
    "claude-sonnet-4-6": "claude-sonnet-5-5",
    "gemini-3-flash-preview": "gemini-3.8-flash",
};

const ALL_MODELS = new Set<string>([
    ...CLAUDE_MAIN_MODELS,
    ...GEMINI_MAIN_MODELS,
    ...CLAUDE_MID_MODELS,
    ...GEMINI_MID_MODELS,
    ...CLAUDE_LOW_MODELS,
    ...GEMINI_LOW_MODELS,
]);

// ---------------------------------------------------------------------------
// Provider inference
// ---------------------------------------------------------------------------

export function providerForModel(model: string): Provider {
    if (model.startsWith("claude")) return "claude";
    if (model.startsWith("gemini")) return "gemini";
    throw new Error(`Unknown model id: ${model}`);
}

export function resolveModel(id: string | null | undefined, fallback: string): string {
    const current = (id && LEGACY_MODEL_IDS[id]) || id;
    return current && ALL_MODELS.has(current) ? current : fallback;
}
