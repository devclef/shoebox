/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { version as reactVersion } from 'react';
import { version as reactDomVersion } from 'react-dom';
import { describe, expect, it } from 'vitest';

// Guards against React error #527: react and react-dom must be the same version.
describe('react and react-dom versions', () => {
  it('installed react and react-dom report the same version', () => {
    expect(reactDomVersion).toBe(reactVersion);
  });

  it('package.json pins react and react-dom to the same exact version', () => {
    const packageJsonPath = fileURLToPath(new URL('../package.json', import.meta.url));
    const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const react = packageJson.dependencies.react;
    const reactDom = packageJson.dependencies['react-dom'];

    expect(react).toMatch(/^\d+\.\d+\.\d+$/);
    expect(reactDom).toBe(react);
  });
});
