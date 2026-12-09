import { llm } from "@supportlab/core";

/**
 * 보강 작업용 LLM. 위에서부터 먼저 있는 것을 쓴다.
 * 1) ANTHROPIC_API_KEY → Claude API. ANTHROPIC_MODEL로 모델을 바꿀 수 있다 (기본 claude-haiku-5-5)
 * 2) GEMINI_API_KEY    → Google Gemini API. GEMINI_MODEL로 모델을 바꿀 수 있다 (기본 gemini-flash-latest)
 * 3) OPENAI_API_KEY    → OpenAI API (ChatGPT). OPENAI_MODEL로 모델을 바꿀 수 있다 (기본 gpt-6.2-sol)
 * 4) OLLAMA_URL        → 로컬 모델 (Gemma 등, 0 크레딧)
 * 5) 아무것도 없으면 데모 모드: 규칙 기반으로만 동작 (공고 분석·후기 분석·코치 모두 규칙 기반 대체)
 */
const GEMINI_DEFAULT = "gemini-flash-latest";
const OPENAI_DEFAULT = "gpt-6.2-sol";
const CLAUDE_DEFAULT = "claude-haiku-5-5";

function claude() {
  return new llm.AnthropicClient(process.env.ANTHROPIC_API_KEY!, process.env.ANTHROPIC_MODEL || CLAUDE_DEFAULT);
}
function openai() {
  return new llm.OpenAIClient(process.env.OPENAI_API_KEY!, process.env.OPENAI_MODEL || OPENAI_DEFAULT, { baseUrl: process.env.OPENAI_BASE_URL || undefined });
}
function gemini(timeoutMs?: number) {
  return new llm.GeminiClient(process.env.GEMINI_API_KEY!, process.env.GEMINI_MODEL || GEMINI_DEFAULT, {
    // GEMINI_BASE_URL은 테스트용 (가짜 Gemini 서버). 보통은 비워 둔다
    baseUrl: process.env.GEMINI_BASE_URL || undefined,
    // 첫 모델이 붐비면(503 등) 차례로 쓸 모델. 쉼표로 여러 개. 비우면 gemini-flash-lite-latest
    fallbackModels: process.env.GEMINI_FALLBACK_MODELS !== undefined && process.env.GEMINI_FALLBACK_MODELS.trim() !== "" ? process.env.GEMINI_FALLBACK_MODELS.split(",").map((m) => m.trim()).filter(Boolean) : undefined,
    // 생각 깊이: 기본 minimal (코치 요청이 25초를 넘겼다). minimal · low · medium · high · off
    thinkingLevel: geminiThinking(),
    ...(timeoutMs ? { timeoutMs } : {}),
  });
}

/**
 * 릴스 만들기 역할 나누기 (키가 있는 것만 쓰고, 없으면 기본 AI가 대신한다)
 * - analyze 참고 영상 분석 → Gemini (영상을 소리까지 직접 본다)
 * - plan    기획·대본       → ChatGPT
 * - edit    편집 연출       → AI_EDIT_PROVIDER (claude | openai). 비우면 Claude, 없으면 ChatGPT
 */
export function getLLMFor(role: "analyze" | "plan" | "edit"): llm.LLMClient {
  if (role === "analyze" && process.env.GEMINI_API_KEY) return gemini(40_000);
  if (role === "plan" && process.env.OPENAI_API_KEY) return openai();
  if (role === "edit") {
    const want = (process.env.AI_EDIT_PROVIDER || "claude").toLowerCase();
    if (want === "openai" && process.env.OPENAI_API_KEY) return openai();
    if (process.env.ANTHROPIC_API_KEY) return claude();
    if (process.env.OPENAI_API_KEY) return openai();
  }
  return getLLM();
}

/** 화면에 보여 줄 역할별 담당 AI 이름 */
export function aiPipeline(): Record<"analyze" | "plan" | "edit", string> {
  const name = (c: llm.LLMClient) => (c instanceof llm.GeminiClient ? "Gemini" : c instanceof llm.OpenAIClient ? "ChatGPT" : c instanceof llm.AnthropicClient ? "Claude" : c instanceof llm.OllamaClient ? "로컬 모델" : "기본 틀");
  return { analyze: name(getLLMFor("analyze")), plan: name(getLLMFor("plan")), edit: name(getLLMFor("edit")) };
}

export function getLLM(): llm.LLMClient {
  if (process.env.ANTHROPIC_API_KEY) return claude();
  if (process.env.GEMINI_API_KEY) return gemini();
  if (process.env.OPENAI_API_KEY) return openai();
  if (process.env.OLLAMA_URL) return new llm.OllamaClient(process.env.OLLAMA_MODEL || "gemma4:e4b", process.env.OLLAMA_URL, Number(process.env.OLLAMA_NUM_CTX) || 16384, process.env.OLLAMA_VISION !== "0");
  return new llm.MockLLM(() => "{}", "paid");
}

/** 화면에 보여 줄 현재 AI 상태 */
export function llmStatus(): { mode: "claude" | "gemini" | "openai" | "ollama" | "demo"; label: string } {
  if (process.env.ANTHROPIC_API_KEY) return { mode: "claude", label: `Claude (${process.env.ANTHROPIC_MODEL || CLAUDE_DEFAULT})` };
  if (process.env.GEMINI_API_KEY) return { mode: "gemini", label: `Gemini (${process.env.GEMINI_MODEL || GEMINI_DEFAULT})` };
  if (process.env.OPENAI_API_KEY) return { mode: "openai", label: `ChatGPT (${process.env.OPENAI_MODEL || OPENAI_DEFAULT})` };
  if (process.env.OLLAMA_URL) return { mode: "ollama", label: `로컬 모델 (${process.env.OLLAMA_MODEL || "gemma4:e4b"})` };
  return { mode: "demo", label: "데모 모드 (AI 키 없음 · 규칙 기반)" };
}

const THINKING = ["minimal", "low", "medium", "high", "off"] as const;
type Thinking = (typeof THINKING)[number];
function geminiThinking(): Thinking {
  const v = process.env.GEMINI_THINKING as Thinking | undefined;
  return v && THINKING.includes(v) ? v : "minimal";
}

/** 진단용: 대체 모델 없이 모델 하나를 정해진 설정으로 부르는 Gemini 클라이언트 (키가 없으면 undefined) */
export function geminiProbe(thinkingLevel: Thinking, timeoutMs = 25_000): llm.GeminiClient | undefined {
  if (!process.env.GEMINI_API_KEY) return undefined;
  return new llm.GeminiClient(process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL || GEMINI_DEFAULT, {
    baseUrl: process.env.GEMINI_BASE_URL || undefined,
    fallbackModels: [],
    thinkingLevel,
    timeoutMs,
    rounds: 1,
  });
}
