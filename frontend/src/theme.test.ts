/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import theme, { darkOnlyColorModeManager } from './theme';

/** The owner's palette table from issue #245. */
const ticketTokens = {
  'bg.canvas': '#1b1c1e',
  'bg.surface': '#26282b',
  'bg.raised': '#303236',
  'box.lid': '#4a4d52',
  'border.subtle': '#3a3d41',
  'border.control': '#5a5d63',
  'text.primary': '#e6e6e6',
  'text.secondary': '#c2c5ca',
  'text.muted': '#9a9da3',
  'action.bg': '#4fb3a9',
  'action.hover': '#6fd0c5',
  'action.fg': '#0e1a19',
  'best.bg': '#1f3b38',
} as const;

const indexHtml = readFileSync(
  fileURLToPath(new URL('../index.html', import.meta.url)),
  'utf8'
);

const focusRingStyles = {
  outline: '3px solid var(--chakra-colors-focus-ring)',
  outlineOffset: '2px',
};

const mainSource = readFileSync(
  fileURLToPath(new URL('./main.tsx', import.meta.url)),
  'utf8'
);

function semanticColors(): Record<string, unknown> {
  return theme.semanticTokens.colors as Record<string, unknown>;
}

type Style = Record<string, unknown>;

function buttonTheme() {
  return theme.components.Button as {
    baseStyle: Style;
    sizes: Record<string, Record<string, string>>;
    defaultProps: Record<string, string>;
    variants: {
      primary: Style;
      chip: Style;
      outline: (props: { colorScheme?: string }) => Style;
    };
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

describe('owner palette tokens (#245)', () => {
  it.each(Object.entries(ticketTokens))('%s is %s', (token, value) => {
    expect(semanticColors()[token]).toBe(value);
  });

  it('points box.fg and best.fg at action.bg', () => {
    expect(semanticColors()['box.fg']).toBe(ticketTokens['action.bg']);
    expect(semanticColors()['best.fg']).toBe(ticketTokens['action.bg']);
  });

  it('points box.onSolid at action.fg', () => {
    expect(semanticColors()['box.onSolid']).toBe(ticketTokens['action.fg']);
  });

  it('uses #6fd0c5 for focus.ring and keeps discard.fg', () => {
    expect(semanticColors()['focus.ring']).toBe('#6fd0c5');
    expect(semanticColors()).toHaveProperty('discard.fg');
  });

  it('uses #6d7076 for bar.other (#248)', () => {
    expect(semanticColors()['bar.other']).toBe('#6d7076');
  });

  it('uses #d946ef for event.fg, the Event bracket colour', () => {
    expect(semanticColors()['event.fg']).toBe('#d946ef');
  });

  it('makes gray the default colorScheme for Button and Checkbox', () => {
    expect(buttonTheme().defaultProps.colorScheme).toBe('gray');
    const checkbox = theme.components.Checkbox as {
      defaultProps: Record<string, string>;
    };
    expect(checkbox.defaultProps.colorScheme).toBe('gray');
  });

  it('fills a checked Checkbox with the action colours', () => {
    const checkbox = theme.components.Checkbox as {
      baseStyle: (props: Record<string, unknown>) => { control: Style };
    };
    const control = checkbox.baseStyle({ colorScheme: 'gray', colorMode: 'dark', theme }).control;
    expect(control._checked).toMatchObject({
      bg: 'action.bg',
      borderColor: 'action.bg',
      color: 'action.fg',
      _hover: { bg: 'action.hover' },
    });
  });
});

describe('Button variants (#245)', () => {
  it('uses outline as the default variant', () => {
    expect(buttonTheme().defaultProps.variant).toBe('outline');
  });

  it('styles primary with the action colours', () => {
    expect(buttonTheme().variants.primary).toMatchObject({
      bg: 'action.bg',
      color: 'action.fg',
      fontWeight: '700',
      borderRadius: '10px',
      _hover: { bg: 'action.hover' },
    });
  });

  it('styles outline with a 1px border.control line', () => {
    for (const colorScheme of [undefined, 'gray']) {
      expect(buttonTheme().variants.outline({ colorScheme })).toMatchObject({
        border: '1px solid',
        borderColor: 'border.control',
        bg: 'transparent',
        color: 'text.primary',
      });
    }
  });

  it('keeps a red outline button visibly red', () => {
    const red = buttonTheme().variants.outline({ colorScheme: 'red' });
    expect(red.borderColor).toMatch(/^red\./);
    expect(red.color).toMatch(/^red\./);
  });

  it('styles chip as a 2px pill that fills when aria-pressed is true', () => {
    const chip = buttonTheme().variants.chip;
    expect(chip).toMatchObject({
      borderRadius: 'full',
      border: '2px solid',
      borderColor: 'border.control',
      bg: 'transparent',
    });
    expect(chip['&[aria-pressed="true"]']).toMatchObject({
      bg: 'action.bg',
      color: 'action.fg',
      fontWeight: '700',
    });
  });
});

describe('dark only (#245)', () => {
  it('starts dark and ignores the system colour mode', () => {
    expect(theme.config).toMatchObject({
      initialColorMode: 'dark',
      useSystemColorMode: false,
    });
  });

  it('answers dark even when light is saved', () => {
    const store = new Map<string, string>([['chakra-ui-color-mode', 'light']]);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    });
    try {
      expect(darkOnlyColorModeManager.get()).toBe('dark');
      darkOnlyColorModeManager.set('light');
      expect(store.get('chakra-ui-color-mode')).toBe('dark');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses the dark-only manager in main.tsx and resets the mode before render', () => {
    expect(mainSource).toMatch(
      /<ChakraProvider[^>]*colorModeManager=\{darkOnlyColorModeManager\}/
    );
    expect(mainSource).toMatch(/darkOnlyColorModeManager\.set\('dark'\)/);
    expect(mainSource.indexOf("darkOnlyColorModeManager.set('dark')")).toBeLessThan(
      mainSource.indexOf('createRoot(')
    );
  });

  it('renders no ColorModeScript inside #root, so the app is its first child', () => {
    // index.html resets the mode before first paint instead. A <script>
    // rendered by React would be #root's first child and is never visible,
    // which fails the smoke test's `#root > *` check.
    expect(mainSource).not.toMatch(/<ColorModeScript\b/);
  });

  it('resets the saved mode to dark in index.html before the app loads', () => {
    const reset = indexHtml.indexOf(
      "localStorage.setItem('chakra-ui-color-mode', 'dark')"
    );
    expect(reset).toBeGreaterThan(-1);
    expect(reset).toBeLessThan(indexHtml.indexOf('/src/main.tsx'));
  });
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

describe('focus ring, selection and menu colours (#245 QA)', () => {
  it('has no old sky-blue rgba in any shadow', () => {
    const shadows = theme.shadows as Record<string, string>;
    const bad = Object.entries(shadows).filter(([, v]) => v.includes('14, 165, 233'));
    expect(bad).toEqual([]);
  });

  it('builds the outline shadow from the focus-ring variable', () => {
    expect((theme.shadows as Record<string, string>).outline).toBe(
      '0 0 0 3px var(--chakra-colors-focus-ring)'
    );
  });

  it('uses action.bg and action.fg for selected text', () => {
    expect(theme.styles.global).toMatchObject({
      '*::selection': { bg: 'action.bg', color: 'action.fg' },
    });
  });


  it('puts the menu list and items on bg.surface, raised on hover and focus', () => {
    const menu = theme.components.Menu as { baseStyle: Record<string, Style> };
    expect(menu.baseStyle.list).toMatchObject({
      '--menu-bg': 'var(--chakra-colors-bg-surface)',
      bg: 'bg.surface',
      _dark: { '--menu-bg': 'var(--chakra-colors-bg-surface)' },
    });
    expect(menu.baseStyle.item).toMatchObject({
      bg: 'bg.surface',
      _hover: { bg: 'bg.raised' },
      _focus: { bg: 'bg.raised' },
    });
  });
});

const appSource = readFileSync(
  fileURLToPath(new URL('./App.tsx', import.meta.url)),
  'utf8'
);

const themeSource = readFileSync(
  fileURLToPath(new URL('./theme.ts', import.meta.url)),
  'utf8'
);

const selectStylesSource = readFileSync(
  fileURLToPath(new URL('./styles/selectStyles.ts', import.meta.url)),
  'utf8'
);

/** Every colour name a style tree points at, such as 'brand.500'. */
function colourRefs(): string[] {
  const refs: string[] = [];
  for (const [root, tree] of styleTrees()) {
    walk(tree, root, (_path, _key, value) => {
      if (typeof value === 'string' && /^[a-z]+(\.[a-zA-Z0-9]+)+$/.test(value)) {
        refs.push(value);
      }
    });
  }
  return refs;
}

describe('old palette removed (#253)', () => {
  it.each(['brand', 'accent', 'success', 'warning', 'error'])(
    'has no %s colour scale',
    (scale) => {
      expect(theme.colors).not.toHaveProperty(scale);
    }
  );

  it('has no gradient variants on Button or Badge', () => {
    for (const name of ['Button', 'Badge']) {
      const variants = (theme.components[name] as { variants: Record<string, unknown> })
        .variants;
      expect(variants, name).not.toHaveProperty('gradient');
    }
  });

  it('has no glow shadows', () => {
    expect(theme.shadows).not.toHaveProperty('glow');
    expect(theme.shadows).not.toHaveProperty('glow-dark');
  });

  it('drops the unused keys: opacity, screen sizes, modern and outlined variants', () => {
    expect(theme).not.toHaveProperty('opacity');
    expect(Object.keys(theme.sizes).filter((k) => k.startsWith('screen-'))).toEqual([]);
    for (const name of ['Drawer', 'Modal']) {
      const variants = (theme.components[name] as { variants?: Record<string, unknown> })
        ?.variants;
      expect(variants ?? {}, name).not.toHaveProperty('modern');
    }
    for (const name of ['Input', 'Select', 'Textarea']) {
      const variants = (theme.components[name] as { variants: Record<string, unknown> })
        .variants;
      expect(variants, name).not.toHaveProperty('outlined');
    }
  });

  it('points no style at a deleted scale', () => {
    const bad = colourRefs().filter((ref) =>
      /^(brand|accent|success|warning|error)\./.test(ref)
    );
    expect(bad).toEqual([]);
  });

  it('resolves every token name the styles use', () => {
    const tokens = semanticColors();
    const used = colourRefs().filter((ref) =>
      /^(bg|border|text|action|best|box|focus|bar|discard|event)\./.test(ref)
    );
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((ref) => !(ref in tokens))).toEqual([]);
  });

  it('puts fields on bg.surface with a border.control line', () => {
    const props = { colorScheme: 'gray', colorMode: 'dark', theme };
    const want = { bg: 'bg.surface', borderColor: 'border.control' };
    for (const name of ['Input', 'Select']) {
      const outline = (
        theme.components[name] as {
          variants: { outline: (p: typeof props) => { field: Style } };
        }
      ).variants.outline(props);
      expect(outline.field, name).toMatchObject(want);
    }
    const textarea = (
      theme.components.Textarea as { variants: { outline: (p: typeof props) => Style } }
    ).variants.outline(props);
    expect(textarea).toMatchObject(want);
  });

  it('styles native select and datalist popups with token variables only', () => {
    expect(appSource).toContain('var(--chakra-colors-bg-surface)');
    expect(appSource).toContain('var(--chakra-colors-border-control)');
    expect(appSource).toContain('var(--chakra-colors-text-primary)');
    expect(appSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('keeps hex values in theme.ts to the palette and token table', () => {
    const outsideTokens = themeSource.slice(themeSource.indexOf('styles: {'));
    expect(outsideTokens).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(themeSource).not.toContain('linear-gradient');
  });

  it('has no hex colours in the react-select styles', () => {
    expect(selectStylesSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
