/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: 'var(--app-bg)',
        foreground: 'var(--app-text)',
        muted: {
          DEFAULT: 'var(--app-component)',
          foreground: 'var(--app-text-muted)',
        },
        border: 'var(--app-border)',
        input: 'var(--app-component)',
        card: {
          DEFAULT: 'var(--app-surface)',
          foreground: 'var(--app-text)',
        },
        accent: {
          DEFAULT: 'var(--app-accent)',
          foreground: 'var(--app-text-inverse)',
          light: 'var(--app-accent-soft)',
        },
        primary: {
          DEFAULT: 'var(--app-text)',
          foreground: 'var(--app-bg)',
        }
      },
      borderRadius: {
        'xl': '16px',
        '2xl': '20px',
      },
      animation: {
        'cursor-blink': 'blink 1s infinite',
      },
      keyframes: {
        blink: {
          '0%, 50%': { opacity: '1' },
          '51%, 100%': { opacity: '0' },
        },
      },
    },
  },
  plugins: [],
  corePlugins: {
    preflight: false,
  }
}
