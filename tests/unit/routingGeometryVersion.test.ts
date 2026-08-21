/**
 * Unit tests for Routing Geometry v2 (GeometryEngine)
 *
 * Tests for:
 * - routingGeometryVersionFor() version detection
 * - computeConnectionPinGeometry() normal/minimumLead calculation
 * - computeRoutingKeepout() keepout rectangle and corridor generation
 * - Integration with collapsedNode() layout
 *
 * Design reference: R2_VERTICAL_SLICE_DESIGN.md §2-§3
 */

import { describe, it, expect } from 'vitest';
import { routingGeometryVersionFor, ROUTING_V2_SYMBOL_TYPES, instantiate, lookup } from '../../src/core/symbols/registry';
import {
  computeConnectionPinGeometry,
  computeRoutingKeepout,
} from '../../src/core/symbols/geometry';
import { assertRoutingV2PortComplete } from '../../src/core/symbols/types';
import type { PortAnchor } from '../../src/core/symbols/types';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { DEFAULT_ROUTING_POLICY } from '../../src/core/routing/policy';

registerBuiltinSymbols();

describe('Routing Geometry Version Detection (§2.1)', () => {
  describe('routingGeometryVersionFor()', () => {
    it('should return v2 for mux type regardless of variant', () => {
      expect(routingGeometryVersionFor('mux', 'default')).toBe(2);
      expect(routingGeometryVersionFor('mux', 'selector')).toBe(2);
      expect(routingGeometryVersionFor('mux', 'any-variant')).toBe(2);
    });

    it('should return v2 for ff type with dff-prefixed variants', () => {
      expect(routingGeometryVersionFor('ff', 'dff')).toBe(2);
      expect(routingGeometryVersionFor('ff', 'dff-reset')).toBe(2);
      expect(routingGeometryVersionFor('ff', 'dff-enable')).toBe(2);
      expect(routingGeometryVersionFor('ff', 'dff-reset-enable')).toBe(2);
      expect(routingGeometryVersionFor('ff', 'dff-set-reset')).toBe(2);
    });

    it('should return v1 for ff type with non-dff variants', () => {
      expect(routingGeometryVersionFor('ff', 'latch')).toBe(1);
      expect(routingGeometryVersionFor('ff', 'default')).toBe(1); // default is dff, so actually v2
    });

    it('should return v2 for symbol types migrated in R5 (logic/memory/cdc/clock/io/junction/bus)', () => {
      // R5_SYMBOL_MIGRATION_DESIGN.md §2: these types use only canonical
      // left/right/top/bottom port sides across every symbol def, confirmed
      // by grep before promotion, so they migrated to v2 in R5.
      expect(routingGeometryVersionFor('logic', 'and')).toBe(2);
      expect(routingGeometryVersionFor('logic', 'or')).toBe(2);
      expect(routingGeometryVersionFor('memory', 'default')).toBe(2);
      expect(routingGeometryVersionFor('cdc', 'default')).toBe(2);
      expect(routingGeometryVersionFor('clock', 'default')).toBe(2);
      expect(routingGeometryVersionFor('io', 'default')).toBe(2);
      expect(routingGeometryVersionFor('junction', 'default')).toBe(2);
      expect(routingGeometryVersionFor('bus', 'default')).toBe(2);
    });

    it('should return v1 for non-electrical symbol types (module/legend/region)', () => {
      // These are frame/annotation/region symbols, not real circuit
      // components with ConnectionPins in the same sense — out of scope
      // per R5_SYMBOL_MIGRATION_DESIGN.md §2.
      expect(routingGeometryVersionFor('module', 'default')).toBe(1);
      expect(routingGeometryVersionFor('legend', 'default')).toBe(1);
      expect(routingGeometryVersionFor('region', 'default')).toBe(1);
    });

    it('ROUTING_V2_SYMBOL_TYPES should be exportable and contain the R5-migrated set', () => {
      expect(ROUTING_V2_SYMBOL_TYPES.has('mux')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('ff')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('logic')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('memory')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('cdc')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('clock')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('io')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('junction')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('bus')).toBe(true);
      expect(ROUTING_V2_SYMBOL_TYPES.has('module')).toBe(false);
      expect(ROUTING_V2_SYMBOL_TYPES.has('legend')).toBe(false);
      expect(ROUTING_V2_SYMBOL_TYPES.has('region')).toBe(false);
    });
  });
});

describe('GeometryEngine - ConnectionPin Geometry (§3)', () => {
  describe('computeConnectionPinGeometry()', () => {
    it('should compute normal vector for left side', () => {
      const anchor: PortAnchor = {
        name: 'D',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 50 },
      };
      const geom = computeConnectionPinGeometry(anchor);
      expect(geom.normal).toEqual({ x: -1, y: 0 });
      expect(geom.minimumLead).toBe(DEFAULT_ROUTING_POLICY.minimumLead.default);
    });

    it('should compute normal vector for right side', () => {
      const anchor: PortAnchor = {
        name: 'Q',
        direction: 'output',
        side: 'right',
        at: { x: 100, y: 50 },
      };
      const geom = computeConnectionPinGeometry(anchor);
      expect(geom.normal).toEqual({ x: 1, y: 0 });
      expect(geom.minimumLead).toBe(14);
    });

    it('should resolve role-specific minimum leads while preserving explicit values', () => {
      const base: PortAnchor = { name: 'P', direction: 'input', side: 'left', at: { x: 0, y: 0 } };
      expect(computeConnectionPinGeometry({ ...base, role: 'clock' }).minimumLead).toBe(
        DEFAULT_ROUTING_POLICY.minimumLead.clock,
      );
      expect(computeConnectionPinGeometry({ ...base, role: 'reset' }).minimumLead).toBe(
        DEFAULT_ROUTING_POLICY.minimumLead.reset,
      );
      expect(computeConnectionPinGeometry({ ...base, role: 'data' }).minimumLead).toBe(
        DEFAULT_ROUTING_POLICY.minimumLead.default,
      );
      expect(computeConnectionPinGeometry({ ...base, role: 'clock', minimumLead: 7 }).minimumLead).toBe(7);
    });

    it('should compute normal vector for top side', () => {
      const anchor: PortAnchor = {
        name: 'EN',
        direction: 'input',
        side: 'top',
        at: { x: 50, y: 0 },
      };
      const geom = computeConnectionPinGeometry(anchor);
      expect(geom.normal).toEqual({ x: 0, y: -1 });
      expect(geom.minimumLead).toBe(14);
    });

    it('should compute normal vector for bottom side', () => {
      const anchor: PortAnchor = {
        name: 'SEL',
        direction: 'input',
        side: 'bottom',
        at: { x: 50, y: 100 },
      };
      const geom = computeConnectionPinGeometry(anchor);
      expect(geom.normal).toEqual({ x: 0, y: 1 });
      expect(geom.minimumLead).toBe(14);
    });

    it('should always return minimumLead=14 for R2', () => {
      const sides: Array<'left' | 'right' | 'top' | 'bottom'> = [
        'left',
        'right',
        'top',
        'bottom',
      ];
      for (const side of sides) {
        const anchor: PortAnchor = {
          name: 'port',
          direction: 'input',
          side,
          at: { x: 50, y: 50 },
        };
        expect(computeConnectionPinGeometry(anchor).minimumLead).toBe(14);
      }
    });
  });

  describe('assertRoutingV2PortComplete()', () => {
    it('should not throw for complete v2 port', () => {
      const pin: PortAnchor = {
        name: 'D',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 50 },
        normal: { x: -1, y: 0 },
        minimumLead: 14,
      };
      expect(() => assertRoutingV2PortComplete(pin)).not.toThrow();
    });

    it('should throw if normal is missing', () => {
      const pin: PortAnchor = {
        name: 'D',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 50 },
        minimumLead: 14,
      };
      expect(() => assertRoutingV2PortComplete(pin)).toThrow(/missing 'normal'/);
    });

    it('should throw if minimumLead is missing', () => {
      const pin: PortAnchor = {
        name: 'D',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 50 },
        normal: { x: -1, y: 0 },
      };
      expect(() => assertRoutingV2PortComplete(pin)).toThrow(/missing 'minimumLead'/);
    });

    it('should throw for invalid normal vector (diagonal)', () => {
      const pin: PortAnchor = {
        name: 'D',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 50 },
        normal: { x: 1, y: 1 }, // diagonal, invalid
        minimumLead: 14,
      };
      expect(() => assertRoutingV2PortComplete(pin)).toThrow(/invalid 'normal'/);
    });

    it('should throw for zero vector', () => {
      const pin: PortAnchor = {
        name: 'D',
        direction: 'input',
        side: 'left',
        at: { x: 0, y: 50 },
        normal: { x: 0, y: 0 }, // zero vector, invalid
        minimumLead: 14,
      };
      expect(() => assertRoutingV2PortComplete(pin)).toThrow(/invalid 'normal'/);
    });
  });
});

describe('Routing Keepout Geometry (§7)', () => {
  describe('computeRoutingKeepout()', () => {
    it('should expand bounds by margin on all sides', () => {
      const bounds = { x: 10, y: 20, w: 100, h: 80 };
      const ports: PortAnchor[] = [];
      const result = computeRoutingKeepout(bounds, ports, 4);

      expect(result.keepout).toEqual({
        x: 6, // 10 - 4
        y: 16, // 20 - 4
        w: 108, // 100 + 2*4
        h: 88, // 80 + 2*4
      });
    });

    it('should use default margin of 4px if not specified', () => {
      const bounds = { x: 0, y: 0, w: 50, h: 50 };
      const ports: PortAnchor[] = [];
      const result = computeRoutingKeepout(bounds, ports);

      expect(result.keepout).toEqual({
        x: -4,
        y: -4,
        w: 58,
        h: 58,
      });
    });

    it('should create corridor for left-side port', () => {
      const bounds = { x: 0, y: 0, w: 100, h: 100 };
      const ports: PortAnchor[] = [
        {
          name: 'D',
          direction: 'input',
          side: 'left',
          at: { x: 0, y: 50 },
          normal: { x: -1, y: 0 },
          minimumLead: 14,
        },
      ];

      const result = computeRoutingKeepout(bounds, ports, 4);
      expect(result.corridors).toHaveLength(1);
      const corridor = result.corridors[0]!;

      // For left port with normal (-1,0), corridor extends leftward from x=0
      expect(corridor.x).toBe(-14);
      expect(corridor.y).toBeCloseTo(50 - 1, 0.1); // y ± corridorWidth/2
      expect(corridor.w).toBe(14);
      expect(corridor.h).toBeCloseTo(2, 0.1);
    });

    it('should create corridor for right-side port', () => {
      const bounds = { x: 0, y: 0, w: 100, h: 100 };
      const ports: PortAnchor[] = [
        {
          name: 'Q',
          direction: 'output',
          side: 'right',
          at: { x: 100, y: 50 },
          normal: { x: 1, y: 0 },
          minimumLead: 14,
        },
      ];

      const result = computeRoutingKeepout(bounds, ports, 4);
      expect(result.corridors).toHaveLength(1);
      const corridor = result.corridors[0]!;

      // For right port with normal (1,0), corridor extends rightward from x=100
      expect(corridor.x).toBe(100);
      expect(corridor.w).toBe(14);
    });

    it('should create corridor for bottom-side port', () => {
      const bounds = { x: 0, y: 0, w: 100, h: 100 };
      const ports: PortAnchor[] = [
        {
          name: 'SEL',
          direction: 'input',
          side: 'bottom',
          at: { x: 50, y: 100 },
          normal: { x: 0, y: 1 },
          minimumLead: 14,
        },
      ];

      const result = computeRoutingKeepout(bounds, ports, 4);
      expect(result.corridors).toHaveLength(1);
      const corridor = result.corridors[0]!;

      // For bottom port with normal (0,1), corridor extends downward from y=100
      expect(corridor.y).toBe(100);
      expect(corridor.h).toBe(14);
    });

    it('should skip ports without normal/minimumLead', () => {
      const bounds = { x: 0, y: 0, w: 100, h: 100 };
      const ports: PortAnchor[] = [
        {
          name: 'legacy',
          direction: 'input',
          side: 'left',
          at: { x: 0, y: 50 },
          // no normal/minimumLead (v1 port)
        },
      ];

      const result = computeRoutingKeepout(bounds, ports, 4);
      expect(result.corridors).toHaveLength(0);
    });

    it('should create corridors for multiple ports', () => {
      const bounds = { x: 0, y: 0, w: 100, h: 100 };
      const ports: PortAnchor[] = [
        {
          name: 'D',
          direction: 'input',
          side: 'left',
          at: { x: 0, y: 33 },
          normal: { x: -1, y: 0 },
          minimumLead: 14,
        },
        {
          name: 'CLK',
          direction: 'input',
          side: 'left',
          at: { x: 0, y: 67 },
          normal: { x: -1, y: 0 },
          minimumLead: 14,
        },
        {
          name: 'Q',
          direction: 'output',
          side: 'right',
          at: { x: 100, y: 50 },
          normal: { x: 1, y: 0 },
          minimumLead: 14,
        },
      ];

      const result = computeRoutingKeepout(bounds, ports, 4);
      expect(result.corridors).toHaveLength(3);
    });
  });
});

describe('SymbolInstance Routing Geometry Integration', () => {
  it('should set routingGeometryVersion=2 for MUX instance', () => {
    const instance = instantiate({
      type: 'mux',
      variant: 'default',
      properties: { inputCount: 2 },
    });

    expect(instance).toBeDefined();
    expect(instance!.routingGeometryVersion).toBe(2);
  });

  it('should set routingGeometryVersion=2 for DFF instance', () => {
    const instance = instantiate({
      type: 'ff',
      variant: 'dff',
      properties: {},
    });

    expect(instance).toBeDefined();
    expect(instance!.routingGeometryVersion).toBe(2);
  });

  it('should set routingGeometryVersion=1 for latch instance', () => {
    const instance = instantiate({
      type: 'ff',
      variant: 'latch',
      properties: {},
    });

    expect(instance).toBeDefined();
    expect(instance!.routingGeometryVersion).toBe(1);
  });

  it('should set routingGeometryVersion=2 for logic gates (migrated in R5)', () => {
    const instance = instantiate({
      type: 'logic',
      variant: 'and',
      properties: {},
    });

    expect(instance).toBeDefined();
    expect(instance!.routingGeometryVersion).toBe(2);
  });

  it('should set routingGeometryVersion=1 for module (never migrated, not electrical)', () => {
    const instance = instantiate({
      type: 'module',
      variant: 'default',
      properties: {},
    });

    expect(instance).toBeDefined();
    expect(instance!.routingGeometryVersion).toBe(1);
  });
});

describe('Layout Integration - collapsedNode Port Geometry', () => {
  it('should compute normal/minimumLead for v2 MUX ports', () => {
    const def = lookup('mux', 'default');
    expect(def).toBeDefined();

    const instance = instantiate({
      type: 'mux',
      variant: 'default',
      properties: { inputCount: 2 },
    });

    expect(instance).toBeDefined();
    expect(instance!.routingGeometryVersion).toBe(2);

    // All MUX ports should have computable geometry
    for (const port of instance!.ports) {
      const geom = computeConnectionPinGeometry(port);
      expect(geom.normal).toBeDefined();
      expect(geom.minimumLead).toBe(14);

      // Should pass validator
      const pin = { ...port, ...geom };
      expect(() => assertRoutingV2PortComplete(pin)).not.toThrow();
    }
  });

  it('should compute normal/minimumLead for v2 DFF ports', () => {
    const instance = instantiate({
      type: 'ff',
      variant: 'dff',
      properties: {},
    });

    expect(instance).toBeDefined();
    expect(instance!.routingGeometryVersion).toBe(2);

    // All DFF ports should have computable geometry
    for (const port of instance!.ports) {
      const geom = computeConnectionPinGeometry(port);
      expect(geom.normal).toBeDefined();
      const expectedLead =
        port.role === 'clock'
          ? DEFAULT_ROUTING_POLICY.minimumLead.clock
          : port.role === 'reset'
            ? DEFAULT_ROUTING_POLICY.minimumLead.reset
            : DEFAULT_ROUTING_POLICY.minimumLead.default;
      expect(geom.minimumLead).toBe(expectedLead);

      const pin = { ...port, ...geom };
      expect(() => assertRoutingV2PortComplete(pin)).not.toThrow();
    }
  });

  it('should NOT compute normal/minimumLead for v1 latch ports', () => {
    const instance = instantiate({
      type: 'ff',
      variant: 'latch',
      properties: {},
    });

    expect(instance).toBeDefined();
    expect(instance!.routingGeometryVersion).toBe(1);

    // v1 ports should not have normal/minimumLead added
    // (geometry functions are only called for v2 in collapsedNode)
    // We're just verifying the version is set correctly
  });

  it('MUX ports should have correct normals matching their sides', () => {
    const instance = instantiate({
      type: 'mux',
      variant: 'default',
      properties: { inputCount: 2 },
    });

    const ports = instance!.ports;

    // I0, I1 on left → normal should be { x: -1, y: 0 }
    const i0 = ports.find((p) => p.name === 'I0');
    const i1 = ports.find((p) => p.name === 'I1');
    expect(i0?.side).toBe('left');
    expect(i1?.side).toBe('left');
    expect(computeConnectionPinGeometry(i0!).normal).toEqual({ x: -1, y: 0 });
    expect(computeConnectionPinGeometry(i1!).normal).toEqual({ x: -1, y: 0 });

    // Y on right → normal should be { x: 1, y: 0 }
    const y = ports.find((p) => p.name === 'Y');
    expect(y?.side).toBe('right');
    expect(computeConnectionPinGeometry(y!).normal).toEqual({ x: 1, y: 0 });

    // SEL on bottom → normal should be { x: 0, y: 1 }
    const sel = ports.find((p) => p.name === 'SEL');
    expect(sel?.side).toBe('bottom');
    expect(computeConnectionPinGeometry(sel!).normal).toEqual({ x: 0, y: 1 });
  });

  it('DFF ports should have correct normals matching their sides', () => {
    const instance = instantiate({
      type: 'ff',
      variant: 'dff',
      properties: {},
    });

    const ports = instance!.ports;

    // D, CLK on left → normal should be { x: -1, y: 0 }
    const d = ports.find((p) => p.name === 'D');
    const clk = ports.find((p) => p.name === 'CLK');
    expect(d?.side).toBe('left');
    expect(clk?.side).toBe('left');
    expect(computeConnectionPinGeometry(d!).normal).toEqual({ x: -1, y: 0 });
    expect(computeConnectionPinGeometry(clk!).normal).toEqual({ x: -1, y: 0 });

    // Q on right → normal should be { x: 1, y: 0 }
    const q = ports.find((p) => p.name === 'Q');
    expect(q?.side).toBe('right');
    expect(computeConnectionPinGeometry(q!).normal).toEqual({ x: 1, y: 0 });
  });

  it('DFF with RST should have correct normal for bottom port', () => {
    const instance = instantiate({
      type: 'ff',
      variant: 'dff-reset',
      properties: {},
    });

    const ports = instance!.ports;

    // RST on bottom → normal should be { x: 0, y: 1 }
    const rst = ports.find((p) => p.name === 'RST');
    expect(rst?.side).toBe('bottom');
    expect(computeConnectionPinGeometry(rst!).normal).toEqual({ x: 0, y: 1 });
  });
});
