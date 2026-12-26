import { convertToModelMessages, createUIMessageStreamResponse, streamText, toUIMessageStream } from 'ai';
import { openai } from '@ai-sdk/openai';
import { createClient } from '@supabase/supabase-js';
import { guardChat, type Caller, type Usage } from '../../../lib/chat-guard';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../../lib/supabase-config';

export const maxDuration = 60;

async function identify(token: string): Promise<Caller | null> {
  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  return {
    // An unconfirmed address proves nothing about who is signing in.
    email: data.user.email_confirmed_at ? data.user.email ?? null : null,
    takeUse: async () => {
      const { data: usage, error: usageError } = await supabase.rpc('ai_usage_take', { p_app: 'ocode' });
      if (usageError || typeof usage?.allowed !== 'boolean') {
        console.error('ai usage check failed', usageError?.message ?? 'unexpected reply');
        return null;
      }
      return usage as Usage;
    },
  };
}

export async function POST(request: Request) {
  const checked = await guardChat(
    request,
    { ALLOWED_EMAILS: process.env.ALLOWED_EMAILS, OPENAI_API_KEY: process.env.OPENAI_API_KEY },
    identify,
  );
  // Plain text, because the chat client shows the response body as the error.
  if ('error' in checked) return new Response(checked.error, { status: checked.status });

  const result = streamText({
    model: openai('gpt-5.5'),
    system: 'You are OCode, a careful coding partner. Give concise, practical help. Do not claim you can access repositories, files, or terminals unless the user has explicitly connected them.',
    messages: await convertToModelMessages(checked.messages),
    maxOutputTokens: 8000,
    abortSignal: request.signal,
  });
  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
