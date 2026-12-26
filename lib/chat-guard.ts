import type { UIMessage } from 'ai';

export const MAX_MESSAGES = 40;
export const MAX_CHARS = 60_000;
export const MAX_BODY_BYTES = 400_000;

export type Usage = { allowed: boolean; reason?: string; limit?: number };
export type Caller = { email: string | null; takeUse: () => Promise<Usage | null> };
export type Refusal = { status: number; error: string };

/** Addresses in ALLOWED_EMAILS. An empty or missing setting allows nobody. */
export function isAllowed(email: string | null, setting: string | undefined): boolean {
  const allowed = (setting ?? '').split(',').map(entry => entry.trim().toLowerCase()).filter(Boolean);
  return !!email && allowed.includes(email.trim().toLowerCase());
}

/** Keeps only the text of user and assistant turns, so a caller can't add system prompts or files. */
export function cleanMessages(input: unknown): UIMessage[] | string {
  if (!Array.isArray(input) || !input.length) return 'Send a message first.';
  if (input.length > MAX_MESSAGES) return 'This conversation is too long. Start a new one.';
  let chars = 0;
  const messages: UIMessage[] = [];
  for (const [index, message] of input.entries()) {
    if (!message || (message.role !== 'user' && message.role !== 'assistant') || !Array.isArray(message.parts)) return 'That message could not be read.';
    const text = message.parts
      .filter((part: { type?: unknown; text?: unknown } | null) => part?.type === 'text' && typeof part.text === 'string')
      .map((part: { text: string }) => part.text).join('\n');
    chars += text.length;
    if (chars > MAX_CHARS) return 'This conversation is too long. Start a new one.';
    if (text.trim()) messages.push({ id: String(index), role: message.role, parts: [{ type: 'text', text }] });
  }
  if (messages.at(-1)?.role !== 'user') return 'Send a message first.';
  return messages;
}

/**
 * Every check between a request and paid AI, cheapest first. The daily count is
 * taken last, so refused requests don't use it up.
 */
export async function guardChat(
  request: Request,
  env: { ALLOWED_EMAILS?: string; OPENAI_API_KEY?: string },
  identify: (token: string) => Promise<Caller | null>,
): Promise<Refusal | { messages: UIMessage[] }> {
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const caller = token ? await identify(token) : null;
  if (!caller) return { status: 401, error: 'Sign in to use OCode.' };
  if (!isAllowed(caller.email, env.ALLOWED_EMAILS)) return { status: 403, error: 'This account does not have access to OCode.' };
  if (!env.OPENAI_API_KEY) return { status: 503, error: 'OCode has no AI key yet. Add OPENAI_API_KEY in the Vercel project settings.' };

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return { status: 413, error: 'This conversation is too long. Start a new one.' };
  let parsed: { messages?: unknown } | null = null;
  try { parsed = JSON.parse(body); } catch { /* handled below */ }
  const messages = cleanMessages(parsed?.messages);
  if (typeof messages === 'string') return { status: 400, error: messages };

  const usage = await caller.takeUse();
  if (!usage) return { status: 503, error: 'OCode is unavailable right now because the daily limit could not be checked.' };
  if (!usage.allowed) {
    if (usage.reason === 'person') return { status: 429, error: `You've used all ${usage.limit} messages for today. They reset at midnight Central time.` };
    if (usage.reason === 'everyone') return { status: 429, error: 'OCode has reached its limit for today. It resets at midnight Central time.' };
    return { status: 503, error: 'OCode is unavailable right now because the daily limit is not set up.' };
  }
  return { messages };
}
