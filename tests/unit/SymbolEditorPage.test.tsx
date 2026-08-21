// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, beforeEach } from 'vitest';
import { SymbolEditorPage } from '../../src/ui/SymbolEditorPage';

describe('SymbolEditorPage', () => {
  beforeEach(() => { cleanup(); localStorage.clear(); });
  it('adds all primitive families from Parts and opens Test Placement', () => {
    render(<SymbolEditorPage />);
    for (const label of ['rect', 'rounded-rect', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'group']) fireEvent.click(screen.getByRole('button', { name: `□ ${label}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Test Placement' }));
    expect(screen.getByText(/ports OK/)).toBeTruthy();
  });
  it('adds a Port through the Port tool and exposes its editor', () => {
    render(<SymbolEditorPage />);
    fireEvent.click(screen.getByRole('button', { name: '● Port' }));
    const svg = document.querySelector('svg');
    expect(svg).toBeTruthy();
    fireEvent.click(svg!, { clientX: 120, clientY: 70 });
    expect(screen.getByText('Port')).toBeTruthy();
  });
});
