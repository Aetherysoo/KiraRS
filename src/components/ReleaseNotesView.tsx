import React, { useMemo, useState } from 'react';

interface ReleaseNotesViewProps {
  notes: string;
  maxLines?: number;
}

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[10px] text-slate-800"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

type NoteBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'para'; text: string };

/**
 * Strips GitHub download-table boilerplate ("Which File Should I Download?", markdown tables,
 * blockquotes about .exe downloads) so in-app update notes stay concise and relevant.
 */
function parseConciseNotes(raw: string): NoteBlock[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: NoteBlock[] = [];
  let skipSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Detect headings
    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      const title = headingMatch[1].trim();
      const lower = title.toLowerCase();
      if (
        lower.includes('which file') ||
        lower.includes('download') ||
        lower.includes('installation')
      ) {
        skipSection = true;
        continue;
      }
      skipSection = false;
      // Skip redundant top-level "KiraRS vX.Y.Z" title since modal already shows it
      if (/^kirars\s+v?\d/i.test(title)) continue;
      blocks.push({ kind: 'heading', text: title });
      continue;
    }

    if (skipSection) continue;
    // Skip markdown tables & horizontal rules & download note blockquotes
    if (trimmed.startsWith('|') || /^[-_*]{3,}$/.test(trimmed) || trimmed.startsWith('>')) {
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({ kind: 'bullet', text: bulletMatch[1].trim() });
    } else {
      blocks.push({ kind: 'para', text: trimmed });
    }
  }

  return blocks;
}

export const ReleaseNotesView: React.FC<ReleaseNotesViewProps> = ({
  notes,
  maxLines = 6,
}) => {
  const [expanded, setExpanded] = useState(false);
  const blocks = useMemo(() => parseConciseNotes(notes), [notes]);

  if (blocks.length === 0) {
    return <p className="text-slate-500 italic text-[11px]">No release notes provided.</p>;
  }

  const hasMore = blocks.length > maxLines;
  const visible = expanded ? blocks : blocks.slice(0, maxLines);

  return (
    <div className="space-y-1.5 text-[11px] leading-relaxed text-slate-700">
      {visible.map((b, i) => {
        if (b.kind === 'heading') {
          return (
            <div key={i} className="font-bold text-slate-900 pt-1 first:pt-0">
              {b.text}
            </div>
          );
        }
        if (b.kind === 'bullet') {
          return (
            <div key={i} className="flex items-start gap-1.5 pl-1">
              <span className="text-blue-600 font-bold leading-relaxed">•</span>
              <span>{renderInline(b.text)}</span>
            </div>
          );
        }
        return <p key={i}>{renderInline(b.text)}</p>;
      })}

      {hasMore && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="pt-1 text-[11px] font-medium text-blue-600 hover:underline"
        >
          {expanded ? 'Show less' : `Show all (${blocks.length - maxLines} more)`}
        </button>
      )}
    </div>
  );
};
