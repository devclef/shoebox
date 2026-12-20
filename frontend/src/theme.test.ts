/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import theme from './theme';

const expectedColorTokens = {
  'bg.canvas': { default: '#FAF7F2', _dark: '#1C1917' },
  'bg.surface': { default: '#FFFFFF', _dark: '#292524' },
  'bg.raised': { default: '#F5F0E8', _dark: '#44403C' },
  'text.primary': { default: '#1C1917', _dark: '#FAFAF9' },
  'text.muted': { default: '#57534E', _dark: '#D6D3D1' },
  'box.fg': { default: '#8A5A1F', _dark: '#D6A461' },
  'box.onSolid': { default: '#FFFFFF', _dark: '#1C1917' },
  'best.fg': { default: '#A16207', _dark: '#FACC15' },
  'discard.fg': { default: '#B91C1C', _dark: '#F87171' },
  'focus.ring': { default: '#2563EB', _dark: '#60A5FA' },
  'border.subtle': { default: '#E7E0D6', _dark: '#44403C' },
} as const;

const focusRingStyles = {
  outline: '3px solid var(--chakra-colors-focus-ring)',
  outlineOffset: '2px',
};

const mainSource = readFileSync(
  fileURLToPath(new URL('./main.tsx', import.meta.url)),
  'utf8'
);

function semanticColors(): Record<string, { default: string; _dark: string }> {
  return theme.semanticTokens.colors as Record<
    string,
    { default: string; _dark: string }
  >;
}

function buttonTheme() {
  return theme.components.Button as {
    baseStyle: Record<string, unknown>;
    sizes: Record<string, Record<string, string>>;
  };
}

describe('D8.1 color tokens', () => {
  it.each(Object.entries(expectedColorTokens))(
    '%s has the specified light and dark values',
    (token, values) => {
      expect(semanticColors()[token]).toEqual(values);
    }
  );
});

describe('D8.2 typography', () => {
  it('uses the DM Sans and Caveat font stacks', () => {
    expect(theme.fonts).toMatchObject({
      heading: '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
      body: '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
      note: '"Caveat", "Comic Sans MS", cursive',
    });
  });

  it('imports only the required self-hosted font CSS', () => {
    const cssImports = Array.from(
      mainSource.matchAll(/^import\s+['"]([^'"]+\.css)['"];?$/gm),
      (match: RegExpExecArray) => match[1]
    );

    expect(cssImports).toEqual([
      '@fontsource/dm-sans/400.css',
      '@fontsource/dm-sans/500.css',
      '@fontsource/dm-sans/600.css',
      '@fontsource/dm-sans/700.css',
      '@fontsource/caveat/400.css',
      '@fontsource/caveat/600.css',
    ]);
    expect(cssImports.every((path) => path.startsWith('@fontsource/'))).toBe(
      true
    );
    expect(mainSource).not.toMatch(/(?:from|import)\s*\(?\s*['"]https?:\/\//);
  });
});

describe('D8.3 focus, size and motion', () => {
  it('provides a visible global focus ring', () => {
    expect(theme.styles.global).toMatchObject({
      '*:focus-visible': focusRingStyles,
    });
  });

  it('turns transitions off for reduced-motion users', () => {
    expect(theme.styles.global).toMatchObject({
      '@media (prefers-reduced-motion: reduce)': {
        '*': {
          transition: 'none',
        },
      },
    });
  });

  it('keeps the Button base style focusable and adds a focus ring', () => {
    const { baseStyle } = buttonTheme();

    expect(baseStyle).not.toHaveProperty('outline');
    expect(baseStyle._focusVisible).toMatchObject(focusRingStyles);
  });

  it.each([
    ['sm', { h: '11', minH: '11', minW: '11', fontSize: 'sm', px: '3' }],
    ['md', { h: '11', minH: '11', minW: '11', fontSize: 'md', px: '4' }],
  ])('gives the %s Button a 44px target', (size, dimensions) => {
    expect(buttonTheme().sizes[size]).toMatchObject(dimensions);
  });

  it('wraps the app in MotionConfig with reducedMotion="user"', () => {
    expect(mainSource).toMatch(
      /<MotionConfig\s+reducedMotion="user">\s*<Router>[\s\S]*<\/Router>\s*<\/MotionConfig>/
    );
  });
});