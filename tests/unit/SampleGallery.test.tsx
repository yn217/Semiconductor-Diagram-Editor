// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';

import { SAMPLES } from '../../src/core/io/sampleReader';
import { SampleGallery } from '../../src/ui/SampleGallery';

describe('SampleGallery', () => {
  it('4つの機能別JSON + CSSサンプルを表示して選択できる', () => {
    const onOpen = vi.fn();
    render(<SampleGallery samples={SAMPLES} onOpen={onOpen} />);

    expect(screen.getByText('4 samples')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /CSSカスケードとテーマ/ })).toHaveTextContent('JSON');
    expect(screen.getByRole('button', { name: /CSSカスケードとテーマ/ })).toHaveTextContent('CSS');
    expect(screen.getByRole('button', { name: /配線とJunction/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /階層とModule表示/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ICG 3表示モード/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /ICG 3表示モード/ }));
    expect(onOpen).toHaveBeenCalledWith('examples/feature-samples/icg-modes.project.json');
  });
});
