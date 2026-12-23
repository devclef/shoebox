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

/** Turns a size token, rem or px value into pixels, or NaN if unknown. */
function resolveSizePx(value: string): number {
  const sizes = theme.sizes as Record<string, unknown>;
  const raw = typeof sizes[value] === 'string' ? (sizes[value] as string) : value;
  const rem = /^(\d+(?:\.\d+)?)rem$/.exec(raw);
  if (rem) return Number(rem[1]) * 16;
  const px = /^(\d+(?:\.\d+)?)px$/.exec(raw);
  if (px) return Number(px[1]);
  return Number.NaN;
}

type Visit = (path: string, key: string, value: unknown) => void;

/** Walks plain objects in a style tree; functions are skipped. */
function walk(node: unknown, path: string, visit: Visit): void {
  if (node === null || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    const childPath = path ? `${path}.${key}` : key;
    visit(childPath, key, value);
    walk(value, childPath, visit);
  }
}

function styleTrees(): Array<[string, unknown]> {
  return [
    ['styles.global', theme.styles.global],
    ['components', theme.components],
  ];
}

describe('theme values Chakra 2 can read', () => {
  it('uses the space and radii scale keys', () => {
    expect(theme).toHaveProperty('space');
    expect(theme).toHaveProperty('radii');
    expect(theme).not.toHaveProperty('spacing');
    expect(theme).not.toHaveProperty('borderRadius');
    expect(theme.radii.xl).toBe('0.75rem');
    expect(theme.space['4']).toBe('1rem');
  });

  it('has a sizes scale entry for 11 that is 44px', () => {
    expect(theme.sizes['11']).toBe('2.75rem');
    expect(resolveSizePx('11')).toBe(44);
  });

  it('sets the body bg and color as semantic token strings', () => {
    const body = (theme.styles.global as Record<string, Record<string, unknown>>)
      .body;
    expect(body.bg).toBe('bg.canvas');
    expect(body.color).toBe('text.primary');
    expect(semanticColors()).toHaveProperty('bg.canvas');
    expect(semanticColors()).toHaveProperty('text.primary');
  });

  it('has no {_light, _dark} objects as style values outside semanticTokens', () => {
    const bad: string[] = [];
    for (const [root, tree] of styleTrees()) {
      walk(tree, root, (path, _key, value) => {
        if (
          value !== null &&
          typeof value === 'object' &&
          '_light' in (value as object)
        ) {
          bad.push(path);
        }
      });
    }
    expect(bad).toEqual([]);
  });

  it('has no bare brand.NNN tokens inside gradient or boxShadow strings', () => {
    const bad: string[] = [];
    for (const [root, tree] of styleTrees()) {
      walk(tree, root, (path, key, value) => {
        if (typeof value !== 'string') return;
        const isCompound =
          value.includes('gradient(') || /shadow/i.test(key);
        if (isCompound && /\bbrand\.\d+/.test(value)) {
          bad.push(`${path}: ${value}`);
        }
      });
    }
    expect(bad).toEqual([]);
  });
});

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

  it.each(['sm', 'md', 'lg'])(
    'gives the %s Button at least a 44px target',
    (size) => {
      const dimensions = buttonTheme().sizes[size];
      for (const prop of ['h', 'minH', 'minW']) {
        expect(dimensions[prop], `${size}.${prop}`).toBeDefined();
        expect(
          resolveSizePx(dimensions[prop]),
          `${size}.${prop} = ${dimensions[prop]}`
        ).toBeGreaterThanOrEqual(44);
      }
    }
  );

  it('wraps the app in MotionConfig with reducedMotion="user"', () => {
    expect(mainSource).toMatch(
      /<MotionConfig\s+reducedMotion="user">\s*<Router>[\s\S]*<\/Router>\s*<\/MotionConfig>/
    );
  });
});