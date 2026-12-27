import { useState } from 'react';

export type SavedChat<M> = { id: string; title: string; at: number; messages: M[] };
const LIMIT = 20;

export function readChats<M>(key: string): SavedChat<M>[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list.filter(chat => chat && Array.isArray(chat.messages)) : [];
  } catch { return []; }
}

export function writeChat<M>(key: string, chat: SavedChat<M>) {
  let list = [chat, ...readChats<M>(key).filter(other => other.id !== chat.id)].slice(0, LIMIT);
  // Long chats can fill the browser's storage, so drop the oldest until it fits.
  while (list.length) {
    try { localStorage.setItem(key, JSON.stringify(list)); return; } catch { list = list.slice(0, -1); }
  }
}

export function removeChat(key: string, id: string) {
  try { localStorage.setItem(key, JSON.stringify(readChats(key).filter(chat => chat.id !== id))); } catch { /* storage is off */ }
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { setDone(false); }
  }
  return <button type="button" className="copy" onClick={copy}>{done ? 'Copied' : label}</button>;
}

/** Splits an answer into words and code, so each block of code can be copied by itself. */
export function splitCode(text: string): { code: boolean; lang: string; body: string }[] {
  const out: { code: boolean; lang: string; body: string }[] = [];
  let rest = text;
  while (rest) {
    const open = rest.match(/(^|\n)```([^\n`]*)\n/);
    if (!open || open.index === undefined) { out.push({ code: false, lang: '', body: rest }); break; }
    const before = rest.slice(0, open.index);
    if (before.trim()) out.push({ code: false, lang: '', body: before });
    rest = rest.slice(open.index + open[0].length);
    const close = rest.search(/(^|\n)```(?=\n|$)/);
    out.push({ code: true, lang: open[2].trim(), body: close < 0 ? rest : rest.slice(0, close) });
    if (close < 0) break;
    rest = rest.slice(close).replace(/^\n?```\n?/, '');
  }
  return out;
}

export function Answer({ text, copyable = true }: { text: string; copyable?: boolean }) {
  return <>{splitCode(text).map((part, index) => part.code
    ? <figure className="code" key={index}><figcaption><span>{part.lang || 'Code'}</span>{copyable && <CopyButton text={part.body} label="Copy" />}</figcaption><pre><code>{part.body}</code></pre></figure>
    : <p key={index}>{part.body.trim()}</p>)}
    {copyable && text.trim() && <CopyButton text={text} label="Copy whole answer" />}</>;
}

const EXAMPLE = `A row goes missing when two rows share the same ID, because the second one replaces the first. Count them before you merge:

\`\`\`python
dupes = df[df.duplicated("ticket_id", keep=False)]
print(dupes.sort_values("ticket_id"))
\`\`\`

If that prints anything, decide which row wins first.`;

export function Example() {
  return <section className="example" aria-label="Example conversation">
    <h2>What a conversation looks like</h2>
    <article className="user"><label>You</label><p>My merged spreadsheet has fewer rows than I started with. Why?</p></article>
    <article className="assistant"><label>OCode</label><Answer text={EXAMPLE} copyable={false} /></article>
  </section>;
}

export function PastChats<M>({ chats, current, onOpen, onRemove, onClose }: { chats: SavedChat<M>[]; current: string; onOpen: (chat: SavedChat<M>) => void; onRemove: (id: string) => void; onClose: () => void }) {
  return <section className="past" aria-label="Past chats">
    <div className="past-head"><h2>Past chats</h2><button type="button" onClick={onClose}>Close</button></div>
    {chats.length ? <ul>{chats.map(chat => <li key={chat.id}>
      <button type="button" className="open" aria-current={chat.id === current || undefined} onClick={() => onOpen(chat)}>{chat.title}<small>{new Date(chat.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></button>
      <button type="button" className="forget" aria-label={`Remove ${chat.title}`} onClick={() => onRemove(chat.id)}>Remove</button>
    </li>)}</ul> : <p>Chats you start here are kept on this device, up to 20.</p>}
  </section>;
}
