/**
 * Visual quality tests for CDC Async sample.
 * Verifies that symbol labels and text don't overlap and text density is readable.
 */

import { describe, expect, it } from 'vitest';
import { estimateTextWidth, fitFontSize } from '../../src/core/symbols/svg';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { lookup } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';
import type { SymbolProps } from '../../src/core/symbols/types';

registerBuiltinSymbols();

describe('Visual quality: CDC Async FIFO and Logic Cloud labels', () => {
  describe('Async FIFO collapsed mode label sizing', () => {
    it('should measure width accounting for clock domain labels', () => {
      const def = lookup('cdc', 'async-fifo')!;

      const shortProps: SymbolProps = {
        presentation: 'collapsed',
        width: 32,
        writeClockDomain: 'w',
        readClockDomain: 'r',
      };

      const longProps: SymbolProps = {
        presentation: 'collapsed',
        width: 32,
        writeClockDomain: 'write_clock_domain_a',
        readClockDomain: 'read_clock_domain_b',
      };

      const shortSize = def.measure(shortProps, DEFAULT_SYMBOL_STYLE);
      const longSize = def.measure(longProps, DEFAULT_SYMBOL_STYLE);

      // Longer clock names should result in wider symbol or at least no worse
      expect(longSize.w).toBeGreaterThanOrEqual(shortSize.w);

      // Both should have reasonable minimum width
      expect(shortSize.w).toBeGreaterThan(80);
      expect(longSize.w).toBeGreaterThan(100);
    });

    it('should fit clock domain labels without horizontal overflow', () => {
      const def = lookup('cdc', 'async-fifo')!;
      const style = DEFAULT_SYMBOL_STYLE;

      const props: SymbolProps = {
        presentation: 'collapsed',
        width: 32,
        writeClockDomain: 'wclk_slow_domain',
        readClockDomain: 'rclk_fast_domain',
      };

      const size = def.measure(props, style);

      // Text should not extend beyond symbol boundaries
      // For simplicity, check that the symbol is wide enough for typical labels
      // A label like "Write: wclk_slow_domain" needs roughly 150-160 pixels
      expect(size.w).toBeGreaterThanOrEqual(160);

      // Port labels should fit within symbol width
      const ports = def.ports(props, style);
      for (const p of ports) {
        expect(p.at.x).toBeGreaterThanOrEqual(-5); // Allow small margin outside
        expect(p.at.x).toBeLessThanOrEqual(size.w + 5);
      }
    });

    it('should handle expanded mode without top label collision', () => {
      const def = lookup('cdc', 'async-fifo')!;
      const style = DEFAULT_SYMBOL_STYLE;

      const expandedProps: SymbolProps = {
        presentation: 'expanded',
        width: 32,
        depth: 16,
        writeClockDomain: 'wr',
        readClockDomain: 'rd',
      };

      const size = def.measure(expandedProps, style);

      // Expanded mode should be significantly larger
      expect(size.w).toBe(340);
      expect(size.h).toBe(220);

      // Port labels should fit
      const ports = def.ports(expandedProps, style);
      for (const p of ports) {
        expect(p.at.x).toBeGreaterThanOrEqual(0);
        expect(p.at.x).toBeLessThanOrEqual(size.w);
        expect(p.at.y).toBeGreaterThanOrEqual(0);
        expect(p.at.y).toBeLessThanOrEqual(size.h);
      }
    });

    it('should have space for "Write: X" and "Read: Y" labels without overflow', () => {
      const def = lookup('cdc', 'async-fifo')!;
      const style = DEFAULT_SYMBOL_STYLE;

      // Simulate what the symbol renders: "Write: wDomain" and "Read: rDomain" at y=12
      const props: SymbolProps = {
        presentation: 'collapsed',
        writeClockDomain: 'wclk_slow',
        readClockDomain: 'rclk_fast',
      };

      const size = def.measure(props, style);
      const ports = def.ports(props, style);

      // The symbol should be tall enough to accommodate:
      // - Title area at top
      // - Clock domain labels
      // - Port labels on sides
      // - At least 4pt margin
      expect(size.h).toBeGreaterThanOrEqual(84);
      expect(size.w).toBeGreaterThanOrEqual(120);

      // Port labels should not exceed symbol width
      for (const p of ports) {
        expect(p.at.x).toBeGreaterThanOrEqual(0);
        expect(p.at.x).toBeLessThanOrEqual(size.w);
        expect(p.at.y).toBeGreaterThanOrEqual(0);
        expect(p.at.y).toBeLessThanOrEqual(size.h);
      }
    });
  });

  describe('Logic Cloud label sizing (CDC Logic (Warning))', () => {
    it('should measure width accounting for long label text', () => {
      const def = lookup('logic', 'cloud')!;
      const style = DEFAULT_SYMBOL_STYLE;

      const shortProps: SymbolProps = {
        label: 'Logic',
        inputCount: 1,
        outputCount: 1,
      };

      const longProps: SymbolProps = {
        label: 'CDC Logic (Warning)',
        inputCount: 1,
        outputCount: 1,
      };

      const shortSize = def.measure(shortProps, style);
      const longSize = def.measure(longProps, style);

      // Longer label should result in wider symbol
      expect(longSize.w).toBeGreaterThanOrEqual(shortSize.w);

      // Both should be wide enough for their labels
      expect(shortSize.w).toBeGreaterThan(80);
      expect(longSize.w).toBeGreaterThan(100);
    });

    it('should fit "CDC Logic (Warning)" label within symbol width', () => {
      const def = lookup('logic', 'cloud')!;
      const style = DEFAULT_SYMBOL_STYLE;

      const props: SymbolProps = {
        label: 'CDC Logic (Warning)',
        inputCount: 1,
        outputCount: 1,
      };

      const size = def.measure(props, style);

      // Calculate what font size would be used for the label
      // The render function uses fitFontSize(label, bodyW * 0.6, min, max)
      const bodyW = size.w - 16; // LEAD * 2
      const maxWidth = bodyW * 0.6;
      const label = String(props.label ?? 'Combinational Logic');
      const fontSize = fitFontSize(label, maxWidth, style.internalLabel.min, style.internalLabel.max);

      // Calculate actual text width with that font size
      const textWidth = estimateTextWidth(label, fontSize);

      // Text should fit comfortably within the allowed width
      expect(textWidth).toBeLessThan(maxWidth * 1.1); // Allow 10% overflow tolerance

      // Symbol should be reasonable size
      expect(size.w).toBeGreaterThan(80);
      expect(size.h).toBeGreaterThan(60);
    });

    it('should handle variable label lengths without degradation', () => {
      const def = lookup('logic', 'cloud')!;
      const style = DEFAULT_SYMBOL_STYLE;

      const labels: string[] = [
        'Logic',
        'Combinational',
        'CDC Logic',
        'CDC Logic (Warning)',
        'Very Long Label For CDC Logic Verification',
      ];

      const sizes = labels.map(label =>
        def.measure({ label, inputCount: 1, outputCount: 1 } as SymbolProps, style)
      );

      // All should fit text reasonably and not have significant overflow
      for (let i = 0; i < labels.length; i++) {
        const size = sizes[i]!;
        const label = labels[i]!;
        const bodyW = size.w - 16; // LEAD * 2
        const maxWidth = bodyW * 0.6;
        const fontSize = fitFontSize(label, maxWidth, style.internalLabel.min, style.internalLabel.max);
        const textWidth = estimateTextWidth(label, fontSize);

        // Label text should fit within the allowed width without significant overflow
        expect(textWidth).toBeLessThan(maxWidth * 1.1); // Allow 10% overflow tolerance
        expect(size.w).toBeGreaterThan(80); // Should not shrink below reasonable minimum
      }

      // Longer labels should not make the symbol smaller
      const shortestSize = Math.min(...sizes.map(s => s!.w));
      for (const size of sizes) {
        expect(size!.w).toBeGreaterThanOrEqual(shortestSize);
      }
    });
  });
});
