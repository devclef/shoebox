import { extendTheme, type ColorModeProviderProps } from '@chakra-ui/react';

type StorageManager = NonNullable<ColorModeProviderProps['colorModeManager']>;

/** The owner's palette (issue #245). The app is dark only. */
export const palette = {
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

/**
 * Colour mode manager that always answers 'dark' and stores 'dark', so an
 * old saved 'light' value in localStorage cannot switch the app to light.
 */
export const darkOnlyColorModeManager: StorageManager = {
  type: 'localStorage',
  ssr: false,
  get: () => 'dark',
  set: () => {
    try {
      window.localStorage.setItem('chakra-ui-color-mode', 'dark');
    } catch {
      // Storage can be blocked; the manager still answers 'dark'.
    }
  },
};

/** Colour schemes that use the neutral outline instead of a coloured one. */
const NEUTRAL_SCHEMES = new Set(['gray']);

const theme = extendTheme({
  fonts: {
    heading: '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
    body: '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif',
    note: '"Caveat", "Comic Sans MS", cursive',
    mono: '"Fira Code", "JetBrains Mono", "Consolas", monospace',
  },
  fontSizes: {
    xs: '0.75rem',
    sm: '0.875rem',
    md: '1rem',
    lg: '1.125rem',
    xl: '1.25rem',
    '2xl': '1.5rem',
    '3xl': '1.875rem',
    '4xl': '2.25rem',
    '5xl': '3rem',
    '6xl': '3.75rem',
  },
  fontWeights: {
    light: '300',
    normal: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
    extrabold: '800',
  },
  lineHeights: {
    tight: '1.25',
    snug: '1.375',
    normal: '1.5',
    relaxed: '1.625',
    loose: '2',
  },
  letterSpacings: {
    tighter: '-0.05em',
    tight: '-0.025em',
    normal: '0',
    wide: '0.025em',
    wider: '0.05em',
    widest: '0.1em',
  },
  space: {
    ...{
      '0': '0px',
      '0.5': '0.125rem',
      '1': '0.25rem',
      '1.5': '0.375rem',
      '2': '0.5rem',
      '2.5': '0.625rem',
      '3': '0.75rem',
      '3.5': '0.875rem',
      '4': '1rem',
      '5': '1.25rem',
      '6': '1.5rem',
      '7': '1.75rem',
      '8': '2rem',
      '9': '2.25rem',
      '10': '2.5rem',
      '11': '2.75rem',
      '12': '3rem',
      '14': '3.5rem',
      '16': '4rem',
      '20': '5rem',
      '24': '6rem',
      '28': '7rem',
      '32': '8rem',
      '36': '9rem',
      '40': '10rem',
      '44': '11rem',
      '48': '12rem',
      '52': '13rem',
      '56': '14rem',
      '60': '15rem',
      '64': '16rem',
      '72': '18rem',
      '80': '20rem',
      '96': '24rem',
    },
  },
  sizes: {
    '11': '2.75rem',
    '12': '3rem',
  },
  radii: {
    none: '0',
    sm: '0.125rem',
    base: '0.25rem',
    md: '0.375rem',
    lg: '0.5rem',
    xl: '0.75rem',
    '2xl': '1rem',
    '3xl': '1.5rem',
    '4xl': '2rem',
    full: '9999px',
  },
  semanticTokens: {
    colors: {
      ...palette,
      'box.fg': palette['action.bg'],
      'best.fg': palette['action.bg'],
      'box.onSolid': palette['action.fg'],
      'focus.ring': palette['action.hover'],
      /** Event brackets under Around this day (#248). */
      'event.fg': '#d946ef',
      /** Around this day bars for days outside the current Event (#248). */
      'bar.other': '#6d7076',
      'discard.fg': {
        default: '#B91C1C',
        _dark: '#F87171',
      },
    },
  },
  styles: {
    global: {
      body: {
        bg: 'bg.canvas',
        color: 'text.primary',
      },
      '*::selection': {
        bg: 'action.bg',
        color: 'action.fg',
      },
      '*:focus-visible': {
        outline: '3px solid var(--chakra-colors-focus-ring)',
        outlineOffset: '2px',
      },
      '@media (prefers-reduced-motion: reduce)': {
        '*': {
          transition: 'none',
        },
      },
    },
  },
  shadows: {
    'card': '0 2px 8px rgba(0, 0, 0, 0.08)',
    'card-hover': '0 8px 24px rgba(0, 0, 0, 0.12)',
    'inner': 'inset 0 2px 4px 0 rgba(0, 0, 0, 0.06)',
    'outline': '0 0 0 3px var(--chakra-colors-focus-ring)',
    'sm': '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
    'md': '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
    'lg': '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
    'xl': '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
  },
  components: {
    Button: {
      variants: {
        primary: {
          bg: 'action.bg',
          color: 'action.fg',
          fontWeight: '700',
          borderRadius: '10px',
          _hover: {
            bg: 'action.hover',
            _disabled: { bg: 'action.bg' },
          },
          _active: { bg: 'action.hover' },
        },
        outline: ({ colorScheme }: { colorScheme?: string }) => {
          const neutral = !colorScheme || NEUTRAL_SCHEMES.has(colorScheme);
          return {
            border: '1px solid',
            borderColor: neutral ? 'border.control' : `${colorScheme}.400`,
            bg: 'transparent',
            color: neutral ? 'text.primary' : `${colorScheme}.300`,
            _hover: { bg: 'bg.raised' },
            _active: { bg: 'bg.raised' },
          };
        },
        chip: {
          borderRadius: 'full',
          border: '2px solid',
          borderColor: 'border.control',
          bg: 'transparent',
          color: 'text.primary',
          _hover: { bg: 'bg.raised' },
          '&[aria-pressed="true"]': {
            bg: 'action.bg',
            borderColor: 'action.bg',
            color: 'action.fg',
            fontWeight: '700',
            _hover: { bg: 'action.hover', borderColor: 'action.hover' },
          },
        },
      },
      defaultProps: {
        colorScheme: 'gray',
        variant: 'outline',
      },
      baseStyle: {
        borderRadius: 'xl',
        fontWeight: '600',
        transition: 'all 0.2s ease',
        _focusVisible: {
          outline: '3px solid var(--chakra-colors-focus-ring)',
          outlineOffset: '2px',
        },
      },
      sizes: {
        sm: {
          h: '11',
          minH: '11',
          minW: '11',
          fontSize: 'sm',
          px: '3',
        },
        md: {
          h: '11',
          minH: '11',
          minW: '11',
          fontSize: 'md',
          px: '4',
        },
        lg: {
          h: '12',
          minH: '12',
          minW: '12',
          fontSize: 'lg',
          px: '6',
        },
      },
    },
    Checkbox: {
      defaultProps: {
        colorScheme: 'gray',
      },
      baseStyle: {
        control: {
          borderColor: 'border.control',
          _checked: {
            bg: 'action.bg',
            borderColor: 'action.bg',
            color: 'action.fg',
            _hover: { bg: 'action.hover', borderColor: 'action.hover' },
          },
          _indeterminate: {
            bg: 'action.bg',
            borderColor: 'action.bg',
            color: 'action.fg',
          },
        },
      },
    },
    Input: {
      variants: {
        outline: {
          field: { bg: 'bg.surface', borderColor: 'border.control' },
        },
      },
      baseStyle: {
        field: {
          borderRadius: 'xl',
          transition: 'all 0.2s ease',
          color: 'text.primary',
        },
      },
    },
    Select: {
      variants: {
        outline: {
          field: { bg: 'bg.surface', borderColor: 'border.control' },
        },
      },
      baseStyle: {
        field: {
          borderRadius: 'xl',
          transition: 'all 0.2s ease',
          color: 'text.primary',
        },
      },
    },
    Textarea: {
      variants: {
        outline: { bg: 'bg.surface', borderColor: 'border.control' },
      },
      baseStyle: {
        borderRadius: 'xl',
        transition: 'all 0.2s ease',
        color: 'text.primary',
      },
    },
    Badge: {
      variants: {
        subtle: {
          bg: 'best.bg',
          color: 'action.hover',
        },
      },
      baseStyle: {
        borderRadius: 'md',
        fontWeight: '500',
      },
    },
    Alert: {
      variants: {
        solid: {
          container: {
            bg: 'action.bg',
            color: 'action.fg',
            iconColor: 'action.fg',
          },
        },
      },
      baseStyle: {
        container: {
          borderRadius: 'xl',
        },
      },
    },
    Menu: {
      baseStyle: {
        list: {
          '--menu-bg': 'var(--chakra-colors-bg-surface)',
          bg: 'bg.surface',
          borderColor: 'border.subtle',
          _dark: { '--menu-bg': 'var(--chakra-colors-bg-surface)' },
        },
        item: {
          bg: 'bg.surface',
          color: 'text.primary',
          _hover: { bg: 'bg.raised' },
          _focus: { bg: 'bg.raised' },
        },
      },
    },
  },
  config: {
    initialColorMode: 'dark',
    useSystemColorMode: false,
  },
  breakpoints: {
    sm: '640px',
    md: '768px',
    lg: '1024px',
    xl: '1280px',
    '2xl': '1536px',
  },
  zIndices: {
    hide: -1,
    auto: 'auto',
    base: 0,
    dropdown: 1000,
    sticky: 1100,
    banner: 1200,
    overlay: 1300,
    modal: 1400,
    popover: 1500,
    skipLink: 1600,
    toast: 1700,
    tooltip: 1800,
  },
});

export default theme;
