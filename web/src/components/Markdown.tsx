import { parseMarkdown, type Inline } from '../../../src/lib/markdown.ts';

// Renders the article Markdown subset as React elements (never as HTML), the same way the app does.
function Inlines({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.type === 'bold' ? <strong key={i}>{p.text}</strong> : p.type === 'link' ? <a key={i} href={p.url} target="_blank" rel="noopener noreferrer">{p.text}</a> : <span key={i} className="pre-line">{p.text}</span>
      )}
    </>
  );
}
export function Markdown({ source }: { source: string }) {
  return (
    <div className="markdown">
      {parseMarkdown(source).map((b, i) =>
        b.type === 'heading' ? (
          b.level === 1 ? <h2 key={i}><Inlines parts={b.content} /></h2> : b.level === 2 ? <h3 key={i}><Inlines parts={b.content} /></h3> : <h4 key={i}><Inlines parts={b.content} /></h4>
        ) : b.type === 'list' ? (
          <ul key={i}>{b.items.map((item, j) => <li key={j}><Inlines parts={item} /></li>)}</ul>
        ) : (
          <p key={i}><Inlines parts={b.content} /></p>
        )
      )}
    </div>
  );
}
