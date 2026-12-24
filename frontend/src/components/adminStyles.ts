/** Shared look of the admin pages, filters and settings (issue #253). */

/** Page column: at most 1180px wide, centred. */
export const pageProps = { maxW: '1180px', mx: 'auto', w: 'full' } as const;

/** Page title: 34px, weight 700, no icon. */
export const titleProps = { as: 'h1', fontSize: '34px', fontWeight: '700', color: 'text.primary' } as const;

/** Panels: surface background, subtle border, 12px corners. */
export const panelProps = {
  p: 4,
  bg: 'bg.surface',
  borderWidth: '1px',
  borderColor: 'border.subtle',
  borderRadius: '12px',
} as const;

/** Inputs and selects: surface background, control border, 44px tall. */
export const fieldProps = { bg: 'bg.surface', borderColor: 'border.control', minH: '44px' } as const;

/** Name chips in tables, in place of the old coloured badges. */
export const chipProps = { bg: 'bg.raised', color: 'text.primary', textTransform: 'none' } as const;

/** A theme token as a CSS variable, for react-select's plain style objects. */
export const token = (name: string) => `var(--chakra-colors-${name.replace('.', '-')})`;
