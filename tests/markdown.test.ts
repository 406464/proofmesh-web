import { describe, expect, it } from 'vitest';
import { markdownPreviewLine, renderMarkdown } from '../src/core/markdown';
import { formatLeanStatement, tokenizeLean, wrapLabel } from '../src/core/lean';

describe('markdown rendering', () => {
  it('escapes raw html', () => {
    const html = renderMarkdown('<script>alert(1)</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('renders tables and lean fences', () => {
    const html = renderMarkdown('| a | b |\n| - | - |\n| 1 | 2 |\n\n```lean\ntheorem t : True := trivial\n```');
    expect(html).toContain('<table>');
    expect(html).toContain('data-lang="lean"');
    expect(html).toContain('theorem t');
  });

  it('renders inline and display math through KaTeX', () => {
    const inline = renderMarkdown('行内 $x^2$ 公式');
    expect(inline).toContain('class="katex"');
    const display = renderMarkdown('$$\n\\sum_{i=1}^n i\n$$');
    expect(display).toContain('workbench-math-display');
  });

  it('leaves bare amounts with Chinese prose alone', () => {
    const html = renderMarkdown('共 3，其他成员处理剩余节点');
    expect(html).not.toContain('katex');
  });

  it('falls back to the original TeX when KaTeX cannot parse it', () => {
    const html = renderMarkdown('$\\notacommand{$');
    expect(html).toContain('workbench-math-source');
  });

  it('extracts a preview line from markdown', () => {
    expect(markdownPreviewLine('# 标题\n正文')).toBe('标题');
    expect(markdownPreviewLine('- 列表 **重点**')).toBe('列表 重点');
    expect(markdownPreviewLine('')).toBe('（无正文）');
  });
});

describe('lean presentation', () => {
  it('breaks single-line statements at top-level arrows', () => {
    const formatted = formatLeanStatement('∀ n, n > 0 → n ≥ 1 ∧ n ≠ 0');
    expect(formatted.split('\n').length).toBeGreaterThan(1);
  });

  it('keeps multi-line statements untouched', () => {
    const source = 'theorem t :\n  True := trivial';
    expect(formatLeanStatement(source)).toBe(source);
  });

  it('classifies tokens', () => {
    const tokens = tokenizeLean('theorem t : Nat := 3 -- note');
    const classes = tokens.map((token) => token.className);
    expect(classes).toContain('lean-kw');
    expect(classes).toContain('lean-type');
    expect(classes).toContain('lean-num');
    expect(classes).toContain('lean-cmt');
  });

  it('describes the wrap toggle like the engine', () => {
    expect(wrapLabel('theorem t : True := trivial', true)).toBe('原始单行');
    expect(wrapLabel('theorem t :\n True := trivial', true)).toBe('禁止换行');
    expect(wrapLabel('theorem t :\n True := trivial', false)).toBe('自动换行');
  });
});
