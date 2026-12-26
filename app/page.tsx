'use client';

import { useChat } from '@ai-sdk/react';
import { createClient, type Session } from '@supabase/supabase-js';
import { DefaultChatTransport } from 'ai';
import { useEffect, useState, type FormEvent } from 'react';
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
  const { messages, sendMessage, status, error } = useChat({ transport });
  const busy = status === 'submitted' || status === 'streaming';
  const signOut = async () => {
    localStorage.removeItem('ocode-messages');
    await supabase.auth.signOut({ scope: 'local' });
  };

  return <main>
    <aside>
      <div className="brand"><span>⌘</span><strong>OCode</strong></div>
      <p className="eyebrow">YOUR CODING WORKSPACE</p>
      <button className="new" onClick={() => window.location.reload()}>+ New conversation</button>
      <section><b>Connected workspace</b><p>GitHub connection is coming next.</p></section>
      <section><b>How it works</b><p>Chat from any device. OCode never accesses a project or runs a command without a future, explicit connection and approval.</p></section>
      <footer>OCode Web · v0.1 · Created by Nikki</footer>
    </aside>
    <section className="chat">
      <header><div><p className="eyebrow">OCode Web</p><h1>Build from anywhere.</h1></div>{session && <span className="account"><span>{session.user.email}</span><button type="button" onClick={signOut}>Sign out</button></span>}</header>
      {session === undefined && <p className="messages">Loading…</p>}
      {session === null && <SignIn />}
      {session && <><div className="messages">
        {error && <div className="error" role="alert">{error.message || 'Something went wrong. Try again.'}</div>}
        {!messages.length && <div className="empty"><span>⌘</span><h2>What are we making?</h2><p>Start with an idea, a bug, or a repository task. GitHub projects and safe code execution are the next milestones.</p><button onClick={() => sendMessage({ text: starter })}>{starter}</button></div>}
        {messages.map(message => <article className={message.role} key={message.id}><label>{message.role === 'user' ? 'You' : 'OCode'}</label>{message.parts.map((part, index) => part.type === 'text' ? <p key={index}>{part.text}</p> : null)}</article>)}
      </div>
      <form onSubmit={event => { event.preventDefault(); if (input.trim() && !busy) { sendMessage({ text: input }); setInput(''); } }}>
        <textarea value={input} onChange={event => setInput(event.target.value)} placeholder="Ask OCode anything about your project…" rows={3} />
        <div><small>AI responses may be imperfect. Review every change before using it.</small><button disabled={busy} type="submit">{busy ? 'Thinking…' : 'Send ↗'}</button></div>
      </form></>}
    </section>
  </main>;
}
