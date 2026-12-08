import typography from '@tailwindcss/typography';

/** Zoadra Docuwriter theme: midnight indigo, parchment cream, brass gold, soft cyan & violet accents. */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        void: { 950: '#050710', 900: '#0a0d1b', 850: '#0f1326', 800: '#151a33', 700: '#1f2648', 600: '#2d355e', 500: '#3f497a' },
        aether: { 100: '#d8f8ff', 200: '#aef0ff', 300: '#7fe7ff', 400: '#3fd4f5', 500: '#14b4d9', 600: '#0b8aab', 700: '#0a6a85' },
        aura: { 100: '#efe4ff', 200: '#ddc8ff', 300: '#c9a8ff', 400: '#a77bff', 500: '#8a55f7', 600: '#6b3be0', 700: '#4f2aaa', 800: '#33196f' },
        brass: { 100: '#fbf3de', 200: '#f3e2b3', 300: '#e6c77a', 400: '#d4a94a', 500: '#b8892e', 600: '#8f6a22', 700: '#634a19' },
        rust: { 300: '#e08a5e', 400: '#c0643a', 500: '#9c4a28', 600: '#7a391f', 700: '#5a2c1a' },
        parchment: { 50: '#faf6ec', 100: '#f1ead7', 200: '#e9e1cc', 300: '#d6cbb0', 400: '#b8ab8c' },
        ember: { 300: '#ff9a8a', 400: '#ff6b5e', 500: '#e5483c' },
        verdigris: { 300: '#7fd6b4', 400: '#4bbf94', 500: '#2e9c76' },
      },
      fontFamily: {
        display: ['Cinzel', 'Georgia', 'serif'],
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        aura: '0 0 0 1px rgba(167,123,255,.35), 0 0 24px -4px rgba(138,85,247,.5)',
        aether: '0 0 0 1px rgba(63,212,245,.35), 0 0 22px -6px rgba(63,212,245,.55)',
        brass: '0 0 0 1px rgba(212,169,74,.45), 0 0 18px -6px rgba(212,169,74,.5)',
        panel: '0 10px 40px -12px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.04)',
      },
      typography: ({ theme }) => ({
        archive: {
          css: {
            '--tw-prose-body': theme('colors.parchment.200'),
            '--tw-prose-headings': theme('colors.brass.200'),
            '--tw-prose-lead': theme('colors.parchment.300'),
            '--tw-prose-links': theme('colors.aether.300'),
            '--tw-prose-bold': theme('colors.parchment.50'),
            '--tw-prose-counters': theme('colors.brass.400'),
            '--tw-prose-bullets': theme('colors.brass.500'),
            '--tw-prose-hr': 'rgba(212,169,74,.25)',
            '--tw-prose-quotes': theme('colors.parchment.100'),
            '--tw-prose-quote-borders': theme('colors.aura.500'),
            '--tw-prose-captions': theme('colors.parchment.400'),
            '--tw-prose-code': theme('colors.aether.200'),
            '--tw-prose-pre-code': theme('colors.parchment.100'),
            '--tw-prose-pre-bg': 'rgba(4,5,11,.7)',
            '--tw-prose-th-borders': 'rgba(212,169,74,.35)',
            '--tw-prose-td-borders': 'rgba(212,169,74,.15)',
          },
        },
      }),
    },
  },
  plugins: [typography],
};
