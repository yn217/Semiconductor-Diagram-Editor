/**
 * File System Access API mock for E2E tests.
 *
 * Instead of modifying the app source with test-only code, we inject a mock
 * into the page context that returns real FileSystemDirectoryHandle instances
 * wrapping actual temporary directories.
 *
 * This approach:
 * - Keeps app source clean (no test-only hooks)
 * - Provides realistic File System Access API behavior
 * - Allows tests to verify actual file I/O operations
 */

import { Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Mock FileSystemFileHandle that wraps actual file I/O.
 * Implements the subset of FileSystemFileHandle needed by browserWorkspace.ts.
 */
class MockFileHandle {
  constructor(private filePath: string) {}

  async getFile(): Promise<File> {
    const content = fs.readFileSync(this.filePath, 'utf-8');
    return new File([content], path.basename(this.filePath), { type: 'text/plain' });
  }

  async createWritable() {
    return new MockWritable(this.filePath);
  }
}

/**
 * Mock WritableStream for file writes.
 */
class MockWritable {
  constructor(private filePath: string) {}

  async write(content: string | ArrayBuffer): Promise<void> {
    const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
    fs.writeFileSync(this.filePath, text, 'utf-8');
  }

  async close(): Promise<void> {
    // No-op
  }
}

/**
 * Mock FileSystemDirectoryHandle that wraps actual directory I/O.
 * Implements the subset of FileSystemDirectoryHandle needed by browserWorkspace.ts.
 */
class MockDirectoryHandle {
  constructor(private dirPath: string, public readonly name: string = path.basename(dirPath)) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MockDirectoryHandle> {
    const fullPath = path.join(this.dirPath, name);
    if (options?.create) {
      fs.mkdirSync(fullPath, { recursive: true });
    } else if (!fs.existsSync(fullPath)) {
      throw new Error(`Directory not found: ${fullPath}`);
    }
    return new MockDirectoryHandle(fullPath, name);
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<MockFileHandle> {
    const fullPath = path.join(this.dirPath, name);
    if (options?.create) {
      // Create parent directory if needed
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      // Create empty file if it doesn't exist
      if (!fs.existsSync(fullPath)) {
        fs.writeFileSync(fullPath, '', 'utf-8');
      }
    } else if (!fs.existsSync(fullPath)) {
      throw new Error(`File not found: ${fullPath}`);
    }
    return new MockFileHandle(fullPath);
  }

  async *entries(): AsyncIterable<[string, MockDirectoryHandle | MockFileHandle]> {
    const entries = fs.readdirSync(this.dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(this.dirPath, entry.name);
      if (entry.isDirectory()) {
        yield [entry.name, new MockDirectoryHandle(fullPath, entry.name)];
      } else {
        yield [entry.name, new MockFileHandle(fullPath)];
      }
    }
  }

  [Symbol.asyncIterator]() {
    return this.entries();
  }
}

/**
 * Inject a mock showDirectoryPicker into the page that returns a handle to a real directory.
 *
 * This allows tests to exercise the File System Access API without requiring user interaction.
 * The provided directory is used as the backing store for all file operations.
 */
export async function injectFsaMock(page: Page, tempDirPath: string): Promise<void> {
  await page.addInitScript(
    ({ tempDir }) => {
      // Create mock classes in page context
      class PageMockFileHandle {
        constructor(private filePath: string) {}

        async getFile(): Promise<File> {
          const response = await fetch(`/__e2e_read_file?path=${encodeURIComponent(this.filePath)}`);
          if (!response.ok) throw new Error(`Failed to read file: ${this.filePath}`);
          const content = await response.text();
          return new File([content], this.filePath.split('/').pop() || 'file', {
            type: 'text/plain',
          });
        }

        async createWritable() {
          return new PageMockWritable(this.filePath);
        }
      }

      class PageMockWritable {
        constructor(private filePath: string) {}

        async write(content: string | ArrayBuffer): Promise<void> {
          const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
          await fetch(`/__e2e_write_file?path=${encodeURIComponent(this.filePath)}`, {
            method: 'POST',
            body: text,
            headers: { 'Content-Type': 'text/plain' },
          });
        }

        async close(): Promise<void> {}
      }

      class PageMockDirectoryHandle {
        constructor(public readonly name: string, private dirPath: string = tempDir) {}

        async getDirectoryHandle(
          name: string,
          options?: { create?: boolean },
        ): Promise<PageMockDirectoryHandle> {
          const newPath = this.dirPath === '' ? name : `${this.dirPath}/${name}`;
          const response = await fetch(
            `/__e2e_mkdir?path=${encodeURIComponent(newPath)}&create=${options?.create ? 'true' : 'false'}`,
          );
          if (!response.ok) throw new Error(`Directory not found: ${newPath}`);
          return new PageMockDirectoryHandle(name, newPath);
        }

        async getFileHandle(name: string, options?: { create?: boolean }): Promise<PageMockFileHandle> {
          const filePath = this.dirPath === '' ? name : `${this.dirPath}/${name}`;
          if (options?.create) {
            await fetch(`/__e2e_touch_file?path=${encodeURIComponent(filePath)}`, {
              method: 'POST',
            });
          }
          return new PageMockFileHandle(filePath);
        }

        async *entries(): AsyncIterable<[string, PageMockDirectoryHandle | PageMockFileHandle]> {
          const response = await fetch(
            `/__e2e_list_dir?path=${encodeURIComponent(this.dirPath)}`,
          );
          if (!response.ok) return;
          const items: Array<{ name: string; isDir: boolean }> = await response.json();
          for (const item of items) {
            const itemPath = this.dirPath === '' ? item.name : `${this.dirPath}/${item.name}`;
            if (item.isDir) {
              yield [item.name, new PageMockDirectoryHandle(item.name, itemPath)];
            } else {
              yield [item.name, new PageMockFileHandle(itemPath)];
            }
          }
        }

        [Symbol.asyncIterator]() {
          return this.entries();
        }
      }

      // Replace showDirectoryPicker with our mock
      if (!('showDirectoryPicker' in window)) {
        (window as any).showDirectoryPicker = async (): Promise<PageMockDirectoryHandle> => {
          return new PageMockDirectoryHandle('e2e-test-project', tempDir);
        };
      }
    },
    { tempDir: tempDirPath },
  );
}

/**
 * Set up route handlers in Playwright to handle mock file I/O requests.
 *
 * These routes allow the page-context mock to perform actual file operations
 * on the temporary directory, bridging the browser context with Node.js file system.
 */
export async function setupFsaRoutes(page: Page, tempDirPath: string): Promise<void> {
  page.route('/__e2e_read_file', async (route) => {
    try {
      const url = new URL(route.request().url());
      const filePath = url.searchParams.get('path');
      if (!filePath) {
        return route.abort();
      }
      const fullPath = path.join(tempDirPath, filePath);
      const content = fs.readFileSync(fullPath, 'utf-8');
      await route.fulfill({ body: content, contentType: 'text/plain' });
    } catch (error) {
      await route.abort('failed');
    }
  });

  page.route('/__e2e_write_file', async (route) => {
    try {
      const url = new URL(route.request().url());
      const filePath = url.searchParams.get('path');
      if (!filePath) {
        return route.abort();
      }
      const fullPath = path.join(tempDirPath, filePath);
      const body = await route.request().text();
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, body, 'utf-8');
      await route.fulfill({ status: 200, body: 'ok' });
    } catch (error) {
      await route.abort('failed');
    }
  });

  page.route('/__e2e_mkdir', async (route) => {
    try {
      const url = new URL(route.request().url());
      const dirPath = url.searchParams.get('path');
      const create = url.searchParams.get('create') === 'true';
      if (!dirPath) {
        return route.abort();
      }
      const fullPath = path.join(tempDirPath, dirPath);
      if (create) {
        fs.mkdirSync(fullPath, { recursive: true });
        await route.fulfill({ status: 200, body: 'ok' });
      } else if (fs.existsSync(fullPath)) {
        await route.fulfill({ status: 200, body: 'ok' });
      } else {
        await route.abort('notfound');
      }
    } catch (error) {
      await route.abort('failed');
    }
  });

  page.route('/__e2e_touch_file', async (route) => {
    try {
      const url = new URL(route.request().url());
      const filePath = url.searchParams.get('path');
      if (!filePath) {
        return route.abort();
      }
      const fullPath = path.join(tempDirPath, filePath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      if (!fs.existsSync(fullPath)) {
        fs.writeFileSync(fullPath, '', 'utf-8');
      }
      await route.fulfill({ status: 200, body: 'ok' });
    } catch (error) {
      await route.abort('failed');
    }
  });

  page.route('/__e2e_list_dir', async (route) => {
    try {
      const url = new URL(route.request().url());
      const dirPath = url.searchParams.get('path') || '';
      const fullPath = path.join(tempDirPath, dirPath);
      if (!fs.existsSync(fullPath)) {
        return route.abort('notfound');
      }
      const entries = fs.readdirSync(fullPath, { withFileTypes: true });
      const items = entries.map((entry) => ({
        name: entry.name,
        isDir: entry.isDirectory(),
      }));
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(items),
      });
    } catch (error) {
      await route.abort('failed');
    }
  });
}

/**
 * Copy a fixture directory to a temporary directory.
 * Used to set up test projects.
 */
export function copyFixture(fixtureName: string, tempDir: string): void {
  const fixtureDir = path.join(__dirname, 'fixtures', fixtureName);
  if (!fs.existsSync(fixtureDir)) {
    throw new Error(`Fixture not found: ${fixtureDir}`);
  }
  fs.mkdirSync(tempDir, { recursive: true });
  copyDirRecursive(fixtureDir, tempDir);
}

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}
