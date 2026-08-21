/**
 * Simplified File System Access API mock for E2E tests.
 *
 * Sets up a temporary directory and injects a mock showDirectoryPicker
 * that uses HTTP routes to perform actual file I/O operations.
 */

import { Page, Server } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as http from 'http';
import * as url from 'url';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let httpServer: Server | null = null;
let currentTempDir: string | null = null;

/**
 * Start an HTTP server that handles file I/O requests for the FSA mock.
 * The server runs on a random port and is accessible from the browser context.
 */
export async function startFsaServer(): Promise<number> {
  if (httpServer && currentTempDir) {
    // Server already running
    const address = httpServer.address();
    if (typeof address === 'object' && address?.port) {
      return address.port;
    }
  }

  currentTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-fsa-'));

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const parsedUrl = url.parse(req.url || '', true);
        const pathname = parsedUrl.pathname || '';
        const query = parsedUrl.query as Record<string, string | string[]>;

        // CORS headers
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.writeHead(200);
          res.end();
          return;
        }

        if (pathname === '/__e2e/read' && req.method === 'GET') {
          const filePath = query.path as string;
          if (!filePath) {
            res.writeHead(400);
            res.end('Missing path');
            return;
          }
          const fullPath = path.join(currentTempDir!, filePath);
          // Security: ensure path is within temp dir
          if (!fullPath.startsWith(currentTempDir!)) {
            res.writeHead(403);
            res.end('Access denied');
            return;
          }
          const content = fs.readFileSync(fullPath, 'utf-8');
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(content);
        } else if (pathname === '/__e2e/write' && req.method === 'POST') {
          const filePath = query.path as string;
          if (!filePath) {
            res.writeHead(400);
            res.end('Missing path');
            return;
          }
          const fullPath = path.join(currentTempDir!, filePath);
          if (!fullPath.startsWith(currentTempDir!)) {
            res.writeHead(403);
            res.end('Access denied');
            return;
          }
          let body = '';
          req.on('data', (chunk) => {
            body += chunk.toString();
          });
          req.on('end', () => {
            fs.mkdirSync(path.dirname(fullPath), { recursive: true });
            fs.writeFileSync(fullPath, body, 'utf-8');
            res.writeHead(200);
            res.end('ok');
          });
        } else if (pathname === '/__e2e/list' && req.method === 'GET') {
          const dirPath = query.path as string;
          const fullPath = dirPath ? path.join(currentTempDir!, dirPath) : currentTempDir!;
          if (!fullPath.startsWith(currentTempDir!)) {
            res.writeHead(403);
            res.end('Access denied');
            return;
          }
          const entries = fs.readdirSync(fullPath, { withFileTypes: true });
          const items = entries.map((e) => ({
            name: e.name,
            isDir: e.isDirectory(),
          }));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(items));
        } else if (pathname === '/__e2e/mkdir' && req.method === 'POST') {
          const dirPath = query.path as string;
          if (!dirPath) {
            res.writeHead(400);
            res.end('Missing path');
            return;
          }
          const fullPath = path.join(currentTempDir!, dirPath);
          if (!fullPath.startsWith(currentTempDir!)) {
            res.writeHead(403);
            res.end('Access denied');
            return;
          }
          fs.mkdirSync(fullPath, { recursive: true });
          res.writeHead(200);
          res.end('ok');
        } else {
          res.writeHead(404);
          res.end('Not found');
        }
      } catch (error) {
        res.writeHead(500);
        res.end((error as Error).message);
      }
    });

    server.listen(0, 'localhost', () => {
      httpServer = server;
      const address = server.address();
      if (typeof address === 'object' && address?.port) {
        resolve(address.port);
      } else {
        reject(new Error('Could not determine server port'));
      }
    });

    server.on('error', reject);
  });
}

/**
 * Stop the FSA HTTP server and clean up temp directory.
 */
export async function stopFsaServer(): Promise<void> {
  if (httpServer) {
    await new Promise<void>((resolve) => {
      httpServer!.close(() => resolve());
    });
    httpServer = null;
  }
  if (currentTempDir && fs.existsSync(currentTempDir)) {
    fs.rmSync(currentTempDir, { recursive: true, force: true });
    currentTempDir = null;
  }
}

/**
 * Copy a fixture directory to the temp directory used by the FSA mock.
 */
export function copyFixtureToTemp(fixtureName: string): void {
  if (!currentTempDir) {
    throw new Error('FSA server not started');
  }
  const fixtureDir = path.join(__dirname, '..', 'fixtures', fixtureName);
  if (!fs.existsSync(fixtureDir)) {
    throw new Error(`Fixture not found: ${fixtureDir}`);
  }
  copyDirRecursive(fixtureDir, currentTempDir);
}

/**
 * Get the current temp directory path (for direct Node access if needed).
 */
export function getTempDir(): string {
  if (!currentTempDir) {
    throw new Error('FSA server not started');
  }
  return currentTempDir;
}

/**
 * Inject the FSA mock into the page.
 */
export async function injectFsaMock(page: Page, serverPort: number): Promise<void> {
  await page.addInitScript(
    ({ port }) => {
      // Create mock File System API classes in page context
      class MockFileHandle {
        constructor(private filePath: string) {}

        async getFile(): Promise<File> {
          const response = await fetch(
            `http://localhost:${port}/__e2e/read?path=${encodeURIComponent(this.filePath)}`,
          );
          if (!response.ok) throw new Error(`Failed to read: ${this.filePath}`);
          const text = await response.text();
          const fileName = this.filePath.split('/').pop() || 'file';
          return new File([text], fileName, { type: 'text/plain' });
        }

        async createWritable() {
          return new MockWritable(this.filePath);
        }
      }

      class MockWritable {
        constructor(private filePath: string) {}

        async write(data: string | ArrayBuffer): Promise<void> {
          const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
          const response = await fetch(
            `http://localhost:${port}/__e2e/write?path=${encodeURIComponent(this.filePath)}`,
            { method: 'POST', body: text },
          );
          if (!response.ok) throw new Error(`Failed to write: ${this.filePath}`);
        }

        async close(): Promise<void> {}
      }

      class MockDirectoryHandle {
        readonly kind = 'directory';

        constructor(
          public readonly name: string = 'e2e-project',
          private dirPath: string = '',
        ) {}

        async getDirectoryHandle(
          name: string,
          options?: { create?: boolean },
        ): Promise<MockDirectoryHandle> {
          const newPath = this.dirPath ? `${this.dirPath}/${name}` : name;
          if (options?.create) {
            await fetch(
              `http://localhost:${port}/__e2e/mkdir?path=${encodeURIComponent(newPath)}`,
              { method: 'POST' },
            );
          }
          return new MockDirectoryHandle(name, newPath);
        }

        async getFileHandle(name: string, options?: { create?: boolean }): Promise<MockFileHandle> {
          const filePath = this.dirPath ? `${this.dirPath}/${name}` : name;
          if (options?.create) {
            // Create parent directory
            if (this.dirPath) {
              await fetch(
                `http://localhost:${port}/__e2e/mkdir?path=${encodeURIComponent(this.dirPath)}`,
                { method: 'POST' },
              );
            }
            // Create empty file
            await fetch(
              `http://localhost:${port}/__e2e/write?path=${encodeURIComponent(filePath)}`,
              { method: 'POST', body: '' },
            );
          }
          return new MockFileHandle(filePath);
        }

        async *entries(): AsyncIterable<[string, MockDirectoryHandle | MockFileHandle]> {
          const response = await fetch(
            `http://localhost:${port}/__e2e/list?path=${encodeURIComponent(this.dirPath)}`,
          );
          if (!response.ok) return;
          const items: Array<{ name: string; isDir: boolean }> = await response.json();
          for (const item of items) {
            const itemPath = this.dirPath ? `${this.dirPath}/${item.name}` : item.name;
            if (item.isDir) {
              yield [item.name, new MockDirectoryHandle(item.name, itemPath)];
            } else {
              yield [item.name, new MockFileHandle(itemPath)];
            }
          }
        }

        [Symbol.asyncIterator]() {
          return this.entries();
        }
      }

      // Replace showDirectoryPicker if not already present
      if (!('showDirectoryPicker' in window)) {
        (window as any).showDirectoryPicker = async () => {
          return new MockDirectoryHandle();
        };
      }
    },
    { port: serverPort },
  );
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
