import type { ReactNode } from 'react';

/** Inline: `code`, **bold**. Enough for the specs ContractReaper writes. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    return part;
  });
}

/** A small renderer for the Markdown the engine produces: headings, lists, checkboxes, fences, quotes. */
export function Markdown({ source }: { source: string }) {
  const out: ReactNode[] = [];
  const lines = source.split('\n');
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (trimmed.startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) body.push(lines[i++]!.replace(/^ {2}/, ''));
      i++;
      out.push(<pre key={key++}>{body.join('\n')}</pre>);
      continue;
    }
    const h = /^(#{1,3}) (.*)$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      const Tag = (level === 1 ? 'h3' : level === 2 ? 'h4' : 'h5') as 'h3';
      out.push(<Tag key={key++}>{inline(h[2]!)}</Tag>);
      i++;
      continue;
    }
    if (/^(- |\d+\. )/.test(trimmed)) {
      const ordered = /^\d+\. /.test(trimmed);
      const items: ReactNode[] = [];
      while (i < lines.length && /^(- |\d+\. )/.test(lines[i]!.trim())) {
        const text = lines[i]!.trim().replace(/^(- |\d+\. )/, '');
        const box = /^\[( |x)\] (.*)$/.exec(text);
        items.push(
          <li key={i}>
            {box ? (
              <>
                <input type="checkbox" checked={box[1] === 'x'} readOnly aria-label="Acceptance criterion" /> {inline(box[2]!)}
              </>
            ) : (
              inline(text)
            )}
          </li>,
        );
        i++;
        while (i < lines.length && lines[i]!.trim() === '' && lines[i + 1]?.startsWith('  ')) i++;
      }
      out.push(ordered ? <ol key={key++}>{items}</ol> : <ul key={key++}>{items}</ul>);
      continue;
    }
    if (trimmed.startsWith('> ')) {
      out.push(<blockquote key={key++}>{inline(trimmed.slice(2))}</blockquote>);
      i++;
      continue;
    }
    if (trimmed === '') {
      i++;
      continue;
    }
    out.push(<p key={key++}>{inline(trimmed)}</p>);
    i++;
  }
  return <div className="md">{out}</div>;
}
