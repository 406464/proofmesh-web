import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusId } from '../src/components/StatusId';

describe('StatusId', () => {
  it('encodes online with colour, underline class and text status', () => {
    render(<StatusId id="ada" online />);
    const node = screen.getByTitle('ada · 在线');
    expect(node).toHaveClass('status-id', 'is-online');
    expect(node).toHaveAttribute('data-status', 'online');
    expect(node).toHaveAttribute('aria-label', 'ada（在线）');
    expect(node).toHaveTextContent('ada');
  });

  it('encodes offline without the underline class and gives text status', () => {
    render(<StatusId id="bob" online={false} />);
    const node = screen.getByTitle('bob · 离线');
    expect(node).toHaveClass('status-id', 'is-offline');
    expect(node).not.toHaveClass('is-online');
    expect(node).toHaveAttribute('data-status', 'offline');
    expect(node).toHaveAttribute('aria-label', 'bob（离线）');
  });
});
