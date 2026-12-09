import { Fragment } from 'react';
import type { RichText as Document } from '../lib/workbooks/rich-text';

export function RichText({ lines }: { lines: Document }) {
  const groups: Document[] = [];
  for (const line of lines) {
    const previous = groups.at(-1);
    if (previous?.[0].kind === line.kind && (line.kind === 'bullet' || line.kind === 'numbered')) previous.push(line);
    else groups.push([line]);
  }
  function text(line: Document[number]) {
    return line.runs.map((run, index) => <Fragment key={index}>
      {run.bold ? <strong>{run.italic ? <em>{run.text}</em> : run.text}</strong> : run.italic ? <em>{run.text}</em> : run.text}
    </Fragment>);
  }
  return <div className="module-lesson rich-text">
    {groups.map((group, index) => {
      const line = group[0];
      if (line.kind === 'heading') return <h4 key={index}>{text(line)}</h4>;
      if (line.kind === 'paragraph') return <p key={index}>{text(line)}</p>;
      const List = line.kind === 'numbered' ? 'ol' : 'ul';
      return <List key={index}>{group.map((item, i) => <li key={i}>{text(item)}</li>)}</List>;
    })}
  </div>;
}
