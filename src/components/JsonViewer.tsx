import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { convertGenericXmlToJson } from '../lib/amXmlParser';
import { downloadTextFile, formatBytes } from '../lib/capcutGenerator';

type InspectorTab = 'draft_content' | 'draft_meta' | 'generic_json' | 'raw_xml';

interface JsonViewerProps {
  draftContent: Record<string, unknown>;
  draftMetaInfo: Record<string, unknown>;
  rawXml: string;
  projectTitle: string;
}

const MAX_HIGHLIGHT_CHARS = 32000;

function renderHighlightedLine(line: string, lineIndex: number) {
  // Tokenize JSON keys, strings, numbers, booleans, null safely in JSX
  const parts: React.ReactNode[] = [];
  const regex = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <span key={`t-${lineIndex}-${k++}`} className="text-slate-400">
          {line.slice(lastIndex, match.index)}
        </span>
      );
    }
    const token = match[0];
    if (match[1] !== undefined && match[2] !== undefined) {
      parts.push(
        <span key={`k-${lineIndex}-${k++}`} className="text-[#93B4FF]">
          {match[1]}
        </span>
      );
      parts.push(
        <span key={`c-${lineIndex}-${k++}`} className="text-slate-500">
          {match[2]}
        </span>
      );
    } else if (match[1] !== undefined) {
      parts.push(
        <span key={`s-${lineIndex}-${k++}`} className="text-emerald-300">
          {token}
        </span>
      );
    } else if (match[3] !== undefined) {
      parts.push(
        <span key={`b-${lineIndex}-${k++}`} className="text-amber-300">
          {token}
        </span>
      );
    } else {
      parts.push(
        <span key={`n-${lineIndex}-${k++}`} className="text-violet-300">
          {token}
        </span>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    parts.push(
      <span key={`e-${lineIndex}-${k++}`} className="text-slate-400">
        {line.slice(lastIndex)}
      </span>
    );
  }
  return parts;
}

export function JsonViewer({ draftContent, draftMetaInfo, rawXml, projectTitle }: JsonViewerProps) {
  const [tab, setTab] = useState<InspectorTab>('draft_content');
  const [copied, setCopied] = useState(false);

  const output = useMemo(() => {
    try {
      if (tab === 'draft_content') {
        return {
          filename: 'draft_content.json',
          mime: 'application/json',
          text: JSON.stringify(draftContent, null, 2),
        };
      }
      if (tab === 'draft_meta') {
        return {
          filename: 'draft_meta_info.json',
          mime: 'application/json',
          text: JSON.stringify(draftMetaInfo, null, 2),
        };
      }
      if (tab === 'generic_json') {
        const generic = convertGenericXmlToJson(rawXml);
        const safeName = projectTitle.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'preset';
        return {
          filename: `${safeName}.json`,
          mime: 'application/json',
          text: JSON.stringify(generic, null, 2),
        };
      }
      const safeName = projectTitle.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'preset';
      return {
        filename: `${safeName}.xml`,
        mime: 'application/xml',
        text: rawXml,
      };
    } catch (e) {
      return {
        filename: 'output.txt',
        mime: 'text/plain',
        text: e instanceof Error ? e.message : 'Gagal menampilkan hasil.',
      };
    }
  }, [tab, draftContent, draftMetaInfo, rawXml, projectTitle]);

  const byteSize = useMemo(() => new Blob([output.text]).size, [output.text]);
  const lines = useMemo(() => output.text.split('\n'), [output.text]);
  const shouldHighlight = tab !== 'raw_xml' && output.text.length <= MAX_HIGHLIGHT_CHARS;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(output.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored if blocked in sandbox
    }
  }

  return (
    <div className="flex flex-col rounded-2xl bg-[#131726] border border-[#232A42] overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 border-b border-[#232A42]">
        <div className="flex items-center gap-1 p-1 bg-[#0D101B] rounded-xl overflow-x-auto">
          {(
            [
              { id: 'draft_content', label: 'draft_content.json' },
              { id: 'draft_meta', label: 'draft_meta_info.json' },
              { id: 'generic_json', label: 'XML ke JSON' },
              { id: 'raw_xml', label: 'XML Asli' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[#222940] text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0 justify-end">
          <span className="text-xs font-mono text-slate-400 tabular-nums mr-1">
            {formatBytes(byteSize)}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#1D2338] hover:bg-[#272F4A] text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Disalin' : 'Salin'}
          </button>
          <button
            type="button"
            onClick={() => downloadTextFile(output.filename, output.text, output.mime)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#4F7CF7] hover:bg-[#3F6BE8] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh
          </button>
        </div>
      </div>

      {/* Code viewport */}
      <div className="max-h-[460px] overflow-auto p-4 font-mono text-[12px] leading-[1.6] bg-[#0B0E17]">
        {shouldHighlight ? (
          <pre className="m-0">
            <code>
              {lines.map((line, i) => (
                <div key={i} className="flex">
                  <span className="select-none w-10 pr-3 text-right text-slate-600 tabular-nums shrink-0">
                    {i + 1}
                  </span>
                  <span className="whitespace-pre">{renderHighlightedLine(line, i)}</span>
                </div>
              ))}
            </code>
          </pre>
        ) : (
          <pre className="m-0 text-slate-300 whitespace-pre">{output.text}</pre>
        )}
      </div>
    </div>
  );
}
