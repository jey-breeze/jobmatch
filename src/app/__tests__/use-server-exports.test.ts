import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Regression guard.
 *
 * A `'use server'` module may only export async functions. Exporting a plain
 * value — e.g. `export const initialFormState = { ... }` for `useActionState` —
 * compiles and passes `next build` locally, then fails at RUNTIME in production
 * with:
 *
 *   Error: A "use server" file can only export async functions, found object.
 *
 * That is exactly how it reached production here: sign-in returned a 500 on the
 * deployed app while every local check was green. Types are erased, so
 * `export interface` / `export type` remain fine — only runtime values matter.
 */

const SRC = join(process.cwd(), 'src');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

const useServerFiles = walk(SRC).filter((f) => {
  const head = readFileSync(f, 'utf8').slice(0, 200);
  return /^\s*(['"])use server\1/.test(head);
});

describe("'use server' modules", () => {
  it('exist (guard would be vacuous otherwise)', () => {
    expect(useServerFiles.length).toBeGreaterThan(0);
  });

  it.each(useServerFiles.map((f) => [f.replace(SRC, 'src'), f]))(
    '%s exports only async functions',
    (_label, file) => {
      const source = readFileSync(file, 'utf8');

      // `export interface` / `export type` are erased — anything else that
      // exports a binding is a runtime value.
      const valueExports = [
        ...source.matchAll(/^export\s+(const|let|var|class|enum)\s+(\w+)/gm),
      ].map((m) => `${m[1]} ${m[2]}`);

      expect(valueExports, `${file} exports non-function values`).toEqual([]);

      // Every exported function must be async.
      const syncFns = [
        ...source.matchAll(/^export\s+function\s+(\w+)/gm),
      ].map((m) => m[1]);

      expect(syncFns, `${file} exports non-async functions`).toEqual([]);
    },
  );
});
