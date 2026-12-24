import type { ReactNode } from "react";
import { REPO } from "../site.ts";

/** The small part of Markdown that a changelog uses: headings, paragraphs, lists, bold, code and links. */
export function Markdown({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  for (const [i, p] of text.trim().split(/\n{2,}/).entries()) {
    const h = /^(#{3,4})\s+(.+)$/.exec(p);
    if (h) parts.push(h[1].length === 3 ? <h3 key={i}>{inline(h[2])}</h3> : <h4 key={i}>{inline(h[2])}</h4>);
    else if (/^[-*] /.test(p)) parts.push(<ul key={i}>{p.split(/\n(?=[-*] )/).map((l, k) => <li key={k}>{inline(l.replace(/^[-*] /, "").replace(/\n\s*/g, " "))}</li>)}</ul>);
    else parts.push(<p key={i}>{inline(p.replace(/\n/g, " "))}</p>);
  }
  return parts;
}
function inline(s: string): ReactNode[] {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).map((t, i) => {
    const link = /^\[(.+)\]\((.+)\)$/.exec(t);
    if (link) return <a key={i} href={/^\w+:/.test(link[2]) ? link[2] : `${REPO}/blob/main/${link[2].replace(/^\.?\//, "")}`}>{inline(link[1])}</a>;
    if (t[0] === "`") return <code key={i}>{t.slice(1, -1)}</code>;
    return t.startsWith("**") ? <strong key={i}>{t.slice(2, -2)}</strong> : t;
  });
}
