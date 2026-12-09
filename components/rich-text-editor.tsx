'use client';

import { useEffect, useRef } from 'react';
import type { RichText } from '../lib/workbooks/rich-text';

type Line = RichText[number];
type Run = Line['runs'][number];

function readLines(root: HTMLElement): RichText {
  const lines: RichText = [];
  function walk(parent: Node, kind: Line['kind'], marks: Omit<Run, 'text'> = {}) {
    let line: Line | undefined;
    function flush() { line = undefined; }
    function append(text: string, formatting: typeof marks) {
      if (!text) return;
      if (!line) {
        line = { kind, runs: [] };
        lines.push(line);
      }
      const previous = line.runs.at(-1);
      if (previous && previous.bold === formatting.bold && previous.italic === formatting.italic) previous.text += text;
      else line.runs.push({ text, ...formatting });
    }
    function inline(node: Node, formatting: typeof marks) {
      if (node.nodeType === Node.TEXT_NODE) {
        append(node.textContent ?? '', formatting);
        return;
      }
      if (!(node instanceof HTMLElement)) return;
      const tag = node.tagName;
      if (tag === 'BR') { flush(); return; }
      if (['DIV', 'P', 'H3', 'LI', 'UL', 'OL'].includes(tag)) {
        flush();
        const nextKind = tag === 'H3' ? 'heading' : tag === 'LI'
          ? node.parentElement?.tagName === 'OL' ? 'numbered' : 'bullet' : 'paragraph';
        walk(node, nextKind, formatting);
        return;
      }
      for (const child of node.childNodes) inline(child, {
        bold: formatting.bold || (tag === 'B' || tag === 'STRONG' ? true : undefined),
        italic: formatting.italic || (tag === 'I' || tag === 'EM' ? true : undefined),
      });
    }
    for (const child of parent.childNodes) inline(child, marks);
  }
  walk(root, 'paragraph');
  return lines;
}

function writeLines(root: HTMLElement, lines: RichText) {
  root.replaceChildren();
  for (const [index, line] of lines.entries()) {
    const tag = line.kind === 'heading' ? 'h3' : line.kind === 'paragraph' ? 'p' : 'li';
    const node = document.createElement(tag);
    for (const run of line.runs) {
      let piece: Node = document.createTextNode(run.text);
      for (const mark of [run.bold && 'b', run.italic && 'i']) {
        if (!mark) continue;
        const wrapper = document.createElement(mark);
        wrapper.append(piece);
        piece = wrapper;
      }
      node.append(piece);
    }
    if (tag === 'li') {
      const list = lines[index - 1]?.kind === line.kind ? root.lastElementChild! : document.createElement(line.kind === 'numbered' ? 'ol' : 'ul');
      list.append(node);
      if (!list.parentElement) root.append(list);
    } else root.append(node);
  }
}

export function RichTextEditor({ id, body, value, onChange }: {
  id: string; body: string; value?: RichText; onChange: (body: string, rich: RichText) => void;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const local = useRef<RichText | undefined>(undefined);
  useEffect(() => {
    if (!editor.current || (local.current && local.current === value)) return;
    writeLines(editor.current, value ?? body.split(/\n\s*\n/).filter(Boolean)
      .map(text => ({ kind: 'paragraph', runs: [{ text }] })));
  }, [body, value]);

  function update() {
    if (!editor.current) return;
    const lines = readLines(editor.current);
    local.current = lines;
    onChange(lines.map(line => line.runs.map(run => run.text).join('')).join('\n\n'), lines);
  }
  function format(command: string, argument?: string) {
    editor.current?.focus();
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand(command, false, argument);
    update();
  }
  return <div className="rich-editor stack">
    <span id={id + '-label'}>Educational content</span>
    <div className="actions" role="group" aria-label="Text formatting">
      {([['Bold', 'bold'], ['Italic', 'italic'], ['Heading', 'formatBlock', 'h3'], ['Paragraph', 'formatBlock', 'p'],
        ['Bullets', 'insertUnorderedList'], ['Numbered list', 'insertOrderedList']] as const).map(([name, command, argument]) =>
        <button key={name} type="button" className="secondary" onMouseDown={event => event.preventDefault()}
          onClick={() => format(command, argument)}>{name}</button>)}
    </div>
    <div className="rich-editor-input" ref={editor} role="textbox" tabIndex={0} aria-multiline="true"
      aria-labelledby={id + '-label'} contentEditable suppressContentEditableWarning onInput={update}
      onPaste={event => {
        event.preventDefault();
        document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
        update();
      }} onDrop={event => event.preventDefault()} />
  </div>;
}
