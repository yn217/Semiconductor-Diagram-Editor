// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, beforeEach } from 'vitest';
import { SymbolEditorPage } from '../../src/ui/SymbolEditorPage';
import { parseSymbolDefinition } from '../../src/core/symbolLibrary/storage';

const VARIANT_DEFINITION = {
  format: 'semiconductor-symbol', version: '1.0', id: 'test.variant', revision: 1,
  name: 'Base Name', category: 'logic', defaultSize: { width: 160, height: 100 },
  primitives: [{ id: 'body', type: 'rect', x: 20, y: 20, width: 120, height: 60 }],
  ports: [{ id: 'in', name: 'IN', direction: 'input', position: { x: 20, y: 50 }, orientation: 'left' }],
  variants: [{ id: 'compact', name: 'Compact', primitives: [{ id: 'body', type: 'rect', x: 5, y: 5, width: 40, height: 30 }] }],
} as const;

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
  it('persists base metadata and port edits while a visual variant is active', () => {
    localStorage.setItem('semiconductor-symbol-editor-definition', JSON.stringify(VARIANT_DEFINITION));
    render(<SymbolEditorPage />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'compact' } });
    fireEvent.change(screen.getByDisplayValue('Base Name'), { target: { value: 'Edited Name' } });
    fireEvent.click(document.querySelector('circle')!);
    fireEvent.change(screen.getByDisplayValue('IN'), { target: { value: 'DATA_IN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Symbol' }));
    const saved = parseSymbolDefinition(localStorage.getItem('semiconductor-symbol-editor-definition')!);
    expect(saved.name).toBe('Edited Name');
    expect(saved.ports[0]?.name).toBe('DATA_IN');
    expect(saved.variants?.[0]?.primitives?.[0]).toMatchObject({ x: 5, width: 40 });
  });
  it('keeps primitive geometry scoped to the active visual variant', () => {
    localStorage.setItem('semiconductor-symbol-editor-definition', JSON.stringify(VARIANT_DEFINITION));
    render(<SymbolEditorPage />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'compact' } });
    fireEvent.click(document.querySelectorAll('rect')[1]!);
    fireEvent.change(screen.getByLabelText('x'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Symbol' }));
    const saved = parseSymbolDefinition(localStorage.getItem('semiconductor-symbol-editor-definition')!);
    expect(saved.primitives[0]).toMatchObject({ x: 20, width: 120 });
    expect(saved.variants?.[0]?.primitives?.[0]).toMatchObject({ x: 15, width: 40 });
  });
  it('survives Base -> Variant -> Base switching without losing accepted edits', () => {
    localStorage.setItem('semiconductor-symbol-editor-definition', JSON.stringify(VARIANT_DEFINITION));
    render(<SymbolEditorPage />);
    fireEvent.change(screen.getByDisplayValue('Base Name'), { target: { value: 'Stable Name' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'compact' } });
    fireEvent.click(document.querySelectorAll('rect')[1]!);
    fireEvent.change(screen.getByLabelText('x'), { target: { value: '25' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'base' } });
    expect(screen.getByDisplayValue('Stable Name')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save Symbol' }));
    const saved = parseSymbolDefinition(localStorage.getItem('semiconductor-symbol-editor-definition')!);
    expect(saved.name).toBe('Stable Name');
    expect(saved.primitives[0]).toMatchObject({ x: 20 });
    expect(saved.variants?.[0]?.primitives?.[0]).toMatchObject({ x: 25 });
  });
  it('preserves accepted edits after save and reload', () => {
    localStorage.setItem('semiconductor-symbol-editor-definition', JSON.stringify(VARIANT_DEFINITION));
    const first = render(<SymbolEditorPage />);
    fireEvent.change(screen.getByDisplayValue('Base Name'), { target: { value: 'Reloaded Name' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'compact' } });
    fireEvent.click(document.querySelectorAll('rect')[1]!);
    fireEvent.change(screen.getByLabelText('x'), { target: { value: '35' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Symbol' }));
    first.unmount();
    render(<SymbolEditorPage />);
    expect(screen.getByDisplayValue('Reloaded Name')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'compact' } });
    fireEvent.click(document.querySelectorAll('rect')[1]!);
    expect((screen.getByLabelText('x') as HTMLInputElement).value).toBe('35');
  });
  it('supports undo and redo for both base and variant edits', () => {
    localStorage.setItem('semiconductor-symbol-editor-definition', JSON.stringify(VARIANT_DEFINITION));
    render(<SymbolEditorPage />);
    fireEvent.change(screen.getByDisplayValue('Base Name'), { target: { value: 'Undo Name' } });
    fireEvent.click(screen.getByRole('button', { name: '↶ Undo' }));
    expect(screen.getByDisplayValue('Base Name')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '↷ Redo' }));
    expect(screen.getByDisplayValue('Undo Name')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'compact' } });
    fireEvent.click(document.querySelectorAll('rect')[1]!);
    fireEvent.change(screen.getByLabelText('x'), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: '↶ Undo' }));
    expect((screen.getByLabelText('x') as HTMLInputElement).value).toBe('5');
    fireEvent.click(screen.getByRole('button', { name: '↷ Redo' }));
    expect((screen.getByLabelText('x') as HTMLInputElement).value).toBe('45');
  });
});
