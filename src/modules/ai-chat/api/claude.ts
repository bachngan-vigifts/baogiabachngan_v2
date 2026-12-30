import Anthropic from '@anthropic-ai/sdk';
import { AppError } from '../../../core/errors.ts';
import { CRM_GUIDE, HELP_RULES } from '../domain/guide.ts';

/** Cấu hình máy chủ (secret Supabase). Không có URL, model hay prompt nào do trình duyệt chọn. */
export interface AiHelpConfig {
  apiKey: string;
  model?: string;
  fetch?: typeof fetch;
}

export const AI_HELP_DEFAULT_MODEL = 'claude-opus-5-6';
export type HelpTurn = { question: string; answer: string };

/**
 * Hỏi Claude một câu hướng dẫn. Cố ý KHÔNG gửi `tools`, `tool_choice`, MCP hay server tool:
 * mô hình chỉ có thể trả chữ, không có đường nào để thao tác trên CRM thay nhân viên.
 */
export async function askCrmHelper(cfg: AiHelpConfig | undefined, input: { question: string; page: string; history: HelpTurn[] }): Promise<string> {
  if (!cfg?.apiKey) throw new AppError(503, 'Trợ lý AI chưa được cấu hình. Báo quản lý để bật.');
  const client = new Anthropic({ apiKey: cfg.apiKey, maxRetries: 1, timeout: 45_000, ...(cfg.fetch ? { fetch: cfg.fetch } : {}) });
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [];
  for (const turn of input.history) {
    messages.push({ role: 'user', content: turn.question }, { role: 'assistant', content: turn.answer });
  }
  messages.push({ role: 'user', content: (input.page ? `[Nhân viên đang mở trang: ${input.page}]\n` : '') + input.question });
  let response: Anthropic.Beta.Messages.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: cfg.model || AI_HELP_DEFAULT_MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: HELP_RULES + '\n\n' + CRM_GUIDE, cache_control: { type: 'ephemeral' } }],
      messages,
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) throw new AppError(503, 'Khoá AI không hợp lệ. Báo quản lý kiểm tra cấu hình.');
    if (err instanceof Anthropic.RateLimitError) throw new AppError(503, 'AI đang bận, thử lại sau ít phút.');
    throw new AppError(502, 'Chưa kết nối được AI, thử lại sau.');
  }
  if (response.stop_reason === 'refusal') throw new AppError(422, 'AI không trả lời câu này. Hãy hỏi quản lý.');
  const text = response.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n').trim();
  if (!text) throw new AppError(502, 'AI chưa trả lời được, thử lại sau.');
  return text.slice(0, 12_000);
}
