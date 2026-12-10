/* Lean source presentation: smart line-breaking + token highlighting.
 *
 * Ported 1:1 from the Engine's `formatLeanStatement` / `renderHighlightedLean`
 * so the merged proof and prelude look identical to the server-rendered page.
 */

export interface LeanToken {
  text: string;
  className: '' | 'lean-cmt' | 'lean-str' | 'lean-warn' | 'lean-punct' | 'lean-num' | 'lean-type' | 'lean-op' | 'lean-kw';
}

const LEAN_TOKEN_RE =
  /(\/-[\s\S]*?-\/|--[^\n]*|"(?:\\.|[^"\\])*"|\bsorry\b|\b(?:theorem|lemma|def|abbrev|structure|inductive|class|instance|where|by|fun|let|in|have|show|from|match|with|if|then|else|do|return|import|open|namespace|end|section|variable|universe|noncomputable|private|protected|scoped|local|axiom|example|forall|exists)\b|[∀∃→↔∧∨¬⊆⊂∈∉≤≥≠∑∏∫λ∘×∪∩∅⊢]|(?:\b(?:Polynomial|Finset|Fintype|Nat|Int|Rat|Real|Complex|Prop|Type|Sort|Set|List|Option|Multiset|ZMod)\b|[ℕℤℚℝℂ])|\b\d+(?:\.\d+)?\b|[()\[\]{}⟨⟩:,])/g;

const TYPE_RE = /^(?:Polynomial|Finset|Fintype|Nat|Int|Rat|Real|Complex|Prop|Type|Sort|Set|List|Option|Multiset|ZMod|[ℕℤℚℝℂ])$/;
const OP_RE = /^[∀∃→↔∧∨¬⊆⊂∈∉≤≥≠∑∏∫λ∘×∪∩∅⊢]$/;
const PUNCT_RE = /^[()[\]{}⟨⟩:,]$/;

/** Break a single-line Lean statement at top-level arrows for readability. */
export function formatLeanStatement(raw: string | null | undefined): string {
  const text = raw ?? '';
  if (!text || text.includes('\n')) return text;
  const s = text.trim();
  let out = '';
  let depth = 0;
  let indent = 0;
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"' && s[i - 1] !== '\\') inString = !inString;
    if (!inString) {
      if (ch === '(' || ch === '[' || ch === '{' || ch === '⟨') depth++;
      else if (ch === ')' || ch === ']' || ch === '}' || ch === '⟩') depth = Math.max(0, depth - 1);
      if (depth === 0 && (ch === '→' || ch === '↔' || ch === '∧') && s[i - 1] === ' ' && s[i + 1] === ' ') {
        const nextChar = s.slice(i + 2).trimStart()[0] || '';
        if (ch === '∧') indent = Math.min(indent + 1, 3);
        else if (nextChar !== '∀' && nextChar !== '∃') indent = Math.min(indent + 1, 2);
        out += `${ch}\n${'  '.repeat(indent)}`;
        i++;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

export function tokenizeLean(text: string): LeanToken[] {
  const tokens: LeanToken[] = [];
  LEAN_TOKEN_RE.lastIndex = 0;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = LEAN_TOKEN_RE.exec(text)) !== null) {
    if (match.index > last) tokens.push({ text: text.slice(last, match.index), className: '' });
    const token = match[0];
    let className: LeanToken['className'] = 'lean-kw';
    if (token.startsWith('--') || token.startsWith('/-')) className = 'lean-cmt';
    else if (token.startsWith('"')) className = 'lean-str';
    else if (token === 'sorry') className = 'lean-warn';
    else if (PUNCT_RE.test(token)) className = 'lean-punct';
    else if (/^\d/.test(token)) className = 'lean-num';
    else if (TYPE_RE.test(token)) className = 'lean-type';
    else if (OP_RE.test(token)) className = 'lean-op';
    tokens.push({ text: token, className });
    last = match.index + token.length;
  }
  if (last < text.length) tokens.push({ text: text.slice(last), className: '' });
  return tokens;
}

export interface LeanDisplay {
  source: string;
  display: string;
  multiline: boolean;
}

/** Engine `paintLeanPre` semantics: smart mode only reformats single-line bodies. */
export function leanDisplay(raw: string, smartWrap: boolean): LeanDisplay {
  const multiline = raw.includes('\n');
  return {
    source: raw,
    display: smartWrap && !multiline ? formatLeanStatement(raw) : raw,
    multiline,
  };
}

export function wrapLabel(raw: string, smartWrap: boolean): string {
  const multiline = (raw ?? '').includes('\n');
  if (smartWrap) return multiline ? '禁止换行' : '原始单行';
  return multiline ? '自动换行' : '智能断行';
}
