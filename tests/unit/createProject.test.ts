/**
 * Unit tests for new v2 project generation (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §11.3)
 */

import { describe, it, expect } from 'vitest';
import { generateNewV2Project, isValidIdentifier } from '../../src/core/io/createProject';

describe('isValidIdentifier', () => {
  it('should accept valid identifiers', () => {
    expect(isValidIdentifier('top')).toBe(true);
    expect(isValidIdentifier('_top')).toBe(true);
    expect(isValidIdentifier('$top')).toBe(true);
    expect(isValidIdentifier('top123')).toBe(true);
    expect(isValidIdentifier('_my_module')).toBe(true);
    expect(isValidIdentifier('$my$module')).toBe(true);
    expect(isValidIdentifier('a')).toBe(true);
    expect(isValidIdentifier('Z')).toBe(true);
  });

  it('should reject invalid identifiers', () => {
    expect(isValidIdentifier('')).toBe(false);
    expect(isValidIdentifier('123top')).toBe(false); // starts with number
    expect(isValidIdentifier('-top')).toBe(false); // starts with hyphen
    expect(isValidIdentifier('top-module')).toBe(false); // contains hyphen
    expect(isValidIdentifier('top module')).toBe(false); // contains space
    expect(isValidIdentifier('top.module')).toBe(false); // contains dot
    expect(isValidIdentifier('top@module')).toBe(false); // contains @
  });
});

describe('generateNewV2Project', () => {
  it('should generate all required files', () => {
    const project = generateNewV2Project('My Project', 'top');
    const files = Object.keys(project);
    expect(files).toContain('project.json');
    expect(files).toContain('circuit.json');
    expect(files).toContain('drawing-defaults.json');
    expect(files).toContain('diagram.css');
    expect(files).toContain('user-overrides.json');
    expect(files).toContain('layout.json');
  });

  it('should generate valid project.json', () => {
    const project = generateNewV2Project('My Project', 'top');
    const projectJson = JSON.parse(project['project.json']);

    expect(projectJson.format).toBe('semiconductor-diagram-project');
    expect(projectJson.version).toBe('1.0');
    expect(projectJson.circuits).toEqual(['./circuit.json']);
    expect(projectJson.drawing.defaults).toBe('./drawing-defaults.json');
    expect(projectJson.drawing.overrides).toEqual(['./user-overrides.json']);
    expect(projectJson.stylesheets).toEqual(['./diagram.css']);
    expect(projectJson.layout).toBe('./layout.json');
  });

  it('should generate valid circuit.json with top module', () => {
    const project = generateNewV2Project('My Project', 'soc_top');
    const circuitJson = JSON.parse(project['circuit.json']);

    expect(circuitJson.format).toBe('semiconductor-circuit');
    expect(circuitJson.version).toBe('1.0');
    expect(circuitJson.topModule).toBe('soc_top');
    expect(circuitJson.moduleDefinitions).toHaveLength(1);
    expect(circuitJson.moduleDefinitions[0].moduleName).toBe('soc_top');
    expect(circuitJson.moduleDefinitions[0].ports).toEqual([]);
    expect(circuitJson.moduleDefinitions[0].symbols).toEqual([]);
    expect(circuitJson.moduleDefinitions[0].nets).toEqual([]);
  });

  it('should generate valid drawing-defaults.json', () => {
    const project = generateNewV2Project('My Project', 'top');
    const drawingJson = JSON.parse(project['drawing-defaults.json']);

    expect(drawingJson.format).toBe('semiconductor-drawing-settings');
    expect(drawingJson.version).toBe('1.0');
    expect(drawingJson.layoutConstraints).toEqual([]);
  });

  it('should generate diagram.css', () => {
    const project = generateNewV2Project('My Project', 'top');
    const css = project['diagram.css'];

    expect(typeof css).toBe('string');
    expect(css.length).toBeGreaterThan(0);
  });

  it('should generate valid user-overrides.json', () => {
    const project = generateNewV2Project('My Project', 'top');
    const overridesJson = JSON.parse(project['user-overrides.json']);

    expect(overridesJson.format).toBe('semiconductor-user-overrides');
    expect(overridesJson.version).toBe('1.0');
  });

  it('should generate valid layout.json', () => {
    const project = generateNewV2Project('My Project', 'top');
    const layoutJson = JSON.parse(project['layout.json']);

    expect(layoutJson.version).toBe('1.0');
    expect(layoutJson.entities).toEqual([]);
  });

  it('should reject empty project name', () => {
    expect(() => generateNewV2Project('', 'top')).toThrow('プロジェクト名は空にできません');
    expect(() => generateNewV2Project('   ', 'top')).toThrow('プロジェクト名は空にできません');
  });

  it('should reject empty module name', () => {
    expect(() => generateNewV2Project('My Project', '')).toThrow('トップモジュール名は空にできません');
    expect(() => generateNewV2Project('My Project', '   ')).toThrow('トップモジュール名は空にできません');
  });

  it('should reject invalid module name', () => {
    expect(() => generateNewV2Project('My Project', '123top')).toThrow('トップモジュール名');
    expect(() => generateNewV2Project('My Project', 'top-module')).toThrow('トップモジュール名');
  });

  it('should generate valid identifiers with underscores and dollar signs', () => {
    const project = generateNewV2Project('My Project', '_my_module');
    const circuitJson = JSON.parse(project['circuit.json']);
    expect(circuitJson.topModule).toBe('_my_module');

    const project2 = generateNewV2Project('My Project', '$top');
    const circuitJson2 = JSON.parse(project2['circuit.json']);
    expect(circuitJson2.topModule).toBe('$top');
  });

  it('should produce syntactically valid JSON for all files', () => {
    const project = generateNewV2Project('My Project', 'top');
    const files = Object.entries(project);

    for (const [path, content] of files) {
      if (path === 'diagram.css') continue; // Skip CSS

      // Should not throw
      expect(() => JSON.parse(content)).not.toThrow();
    }
  });
});
