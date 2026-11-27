/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{astro,html,js,jsx,md,mdx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: 'var(--ink)',
          soft: 'var(--ink-soft)',
          faint: 'var(--ink-faint)',
        },
        paper: {
          DEFAULT: 'var(--paper)',
          soft: 'var(--paper-soft)',
          line: 'var(--paper-line)',
          glass: 'var(--paper-glass)',
        },
        accent: 'var(--accent)',
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          'sans-serif',
        ],
        serif: [
          '"Songti SC"',
          '"Source Han Serif SC"',
          '"Noto Serif SC"',
          '"Noto Serif CJK SC"',
          '"SimSun"',
          'Georgia',
          'serif',
        ],
      },
      maxWidth: {
        reading: '720px',
      },
      borderRadius: {
        card: '3px',
      },
    },
  },
  plugins: [],
};
