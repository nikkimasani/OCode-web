'use client';

import { useChat } from '@ai-sdk/react';
import { createClient, type Session } from '@supabase/supabase-js';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useEffect, useState, type FormEvent } from 'react';
import { Answer, Example, PastChats, readChats, removeChat, writeChat, type SavedChat } from './chat-bits';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/supabase-config';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { storageKey: 'ocode-auth' } });

// The token is read for each message, so a refreshed sign-in is always used.
const transport = new DefaultChatTransport({
  headers: async (): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession();
    return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
  },
});

const starter = 'Help me plan my next coding task.';

function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setProblem(error.message);
    setBusy(false);
  }
  return <form className="signin" onSubmit={submit}>
    <h2>Sign in</h2>
    <p>Use the same email and password as your other toolbox apps.</p>
    <label>Email<input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} /></label>
    <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
    {problem && <p className="error" role="alert">{problem}</p>}
    <button disabled={busy} type="submit">{busy ? 'Signing in…' : 'Sign in'}</button>
  </form>;
}

export default function Home() {
  const [session, setSession] = useState<Session | null>();
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);
  // Keyed by account, so one person's conversation never shows for the next.
  return <Workspace key={session?.user.id ?? 'signed-out'} session={session} />;
}

function Workspace({ session }: { session: Session | null | undefined }) {
  const [input, setInput] = useState('');
  const [chatId, setChatId] = useState(() => crypto.randomUUID());
  const [chats, setChats] = useState<SavedChat<UIMessage>[]>([]);
  const [showPast, setShowPast] = useState(false);
  const CHATS = `ocode-chats:${session?.user.id ?? 'none'}`;
  const { messages, sendMessage, setMessages, stop, status, error } = useChat({ transport });
  const busy = status === 'submitted' || status === 'streaming';
  useEffect(() => { setChats(readChats<UIMessage>(CHATS)); }, [CHATS]);
  // Saved once an answer has finished, so a half-written one is never kept.
  useEffect(() => {
    if (busy || messages.length < 2) return;
    const first = messages[0].parts.find(part => part.type === 'text');
    writeChat(CHATS, { id: chatId, title: (first?.type === 'text' ? first.text : 'Chat').slice(0, 80), at: Date.now(), messages });
    setChats(readChats<UIMessage>(CHATS));
  }, [busy, messages, chatId, CHATS]);
  const fresh = () => { stop(); setMessages([]); setChatId(crypto.randomUUID()); setShowPast(false); };
  const openChat = (chat: SavedChat<UIMessage>) => { stop(); setChatId(chat.id); setMessages(chat.messages); setShowPast(false); };
  const forget = (id: string) => { removeChat(CHATS, id); setChats(readChats<UIMessage>(CHATS)); };
  const signOut = async () => {
    localStorage.removeItem('ocode-messages');
    await supabase.auth.signOut({ scope: 'local' });
  };

  return <main>
    <aside>
      <div className="brand"><span>⌘</span><strong>OCode</strong></div>
      <button className="new" onClick={fresh}>New conversation</button>
      <section><b>Connected workspace</b><p>GitHub connection is coming next.</p></section>
      <section><b>How it works</b><p>Chat from any device. OCode never accesses a project or runs a command without a future, explicit connection and approval.</p></section>
      <footer>OCode, created by Nikki</footer>
    </aside>
    <section className="chat">
      <header><div><h1>OCode</h1></div>{session && <span className="account"><span>{session.user.email}</span><button type="button" onClick={signOut}>Sign out</button></span>}</header>
      {session === undefined && <p className="messages">Loading…</p>}
      {session === null && <><SignIn /><Example /></>}
      {session && <><div className="bar"><button type="button" onClick={fresh}>New</button><button type="button" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>Past chats</button></div>{showPast && <PastChats chats={chats} current={chatId} onOpen={openChat} onRemove={forget} onClose={() => setShowPast(false)} />}<div className="messages">
        {error && <div className="error" role="alert">{error.message || 'Something went wrong. Try again.'}</div>}
        {!messages.length && <div className="empty"><h2>What are we making?</h2><p>Describe an idea or paste a bug. OCode can’t open your files or run code yet.</p><button onClick={() => sendMessage({ text: starter })}>{starter}</button></div>}
        {messages.map(message => <article className={message.role} key={message.id}><label>{message.role === 'user' ? 'You' : 'OCode'}</label>{message.parts.map((part, index) => part.type !== 'text' ? null : message.role === 'user' ? <p key={index}>{part.text}</p> : <Answer key={index} text={part.text} copyable={!busy || message !== messages.at(-1)} />)}</article>)}
      </div>
      <form onSubmit={event => { event.preventDefault(); if (input.trim() && !busy) { sendMessage({ text: input }); setInput(''); } }}>
        <textarea value={input} onChange={event => setInput(event.target.value)} placeholder="Ask OCode anything about your project…" rows={3} />
        <div><small>AI responses may be imperfect. Review every change before using it.</small><button disabled={busy} type="submit">{busy ? 'Thinking…' : 'Send'}</button></div>
      </form></>}
    </section>
  </main>;
}
