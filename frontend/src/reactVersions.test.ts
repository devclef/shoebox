/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Guards against React error #527 (issue #224): react and react-dom must be
// the exact same version, or the production build renders a blank page.
// Paths resolve from this file, not the process cwd.

function readPackageJson(relativePath: string): {
  version?: string;
  dependencies?: Record<string, string>;
} {
  const path = fileURLToPath(new URL(relativePath, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8'));
}

describe('react and react-dom versions', () => {
  it('package.json gives react and react-dom the same exact version', () => {
    const dependencies = readPackageJson('../package.json').dependencies ?? {};
    const react = dependencies.react;
    const reactDom = dependencies['react-dom'];

    expect(
      react === reactDom,
      `package.json specs differ: react "${react}" vs react-dom "${reactDom}"`,
    ).toBe(true);
    expect(react, `react must be pinned to an exact version, got "${react}"`).toMatch(
      /^\d+\.\d+\.\d+$/,
    );
  });

  it('installed react and react-dom have the same version', () => {
    const react = readPackageJson('../node_modules/react/package.json').version;
    const reactDom = readPackageJson('../node_modules/react-dom/package.json').version;

    expect(
      react === reactDom,
      `installed versions differ: react ${react} vs react-dom ${reactDom}`,
    ).toBe(true);
  });
});
