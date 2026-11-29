/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Display', 'SF Pro Text', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      letterSpacing: {
        tight: '-0.03em',
      },
      colors: {
        brand: {
          50: '#F0F7FF',
          100: '#E0EFFE',
          200: '#BAE0FD',
          300: '#7CC7FC',
          400: '#2997FF',
          500: '#0077ED',
          600: '#0071E3',
          700: '#0071E3',
          800: '#0066CC',
          900: '#004C99',
          950: '#002952',
        },
        blue: {
          50: '#F0F7FF',
          100: '#E0EFFE',
          200: '#BAE0FD',
          300: '#7CC7FC',
          400: '#2997FF',
          500: '#0077ED',
          600: '#0071E3',
          700: '#0071E3',
          800: '#0066CC',
          900: '#004C99',
          950: '#002952',
        },
        neutral: {
          50: '#F5F5F7',
          100: '#ECECF0',
          200: '#E5E5EA',
          300: '#D2D2D7',
          400: '#86868B',
          500: '#6E6E73',
          600: '#515154',
          700: '#3A3A3C',
          800: '#2A2A2D',
          900: '#161617',
          950: '#000000',
        },
        canvas: {
          DEFAULT: '#FBFBFD',
          dark: '#000000',
        },
        surface: {
          DEFAULT: '#F5F5F7',
          dark: '#161617',
        },
        ink: {
          DEFAULT: '#1D1D1F',
          muted: '#6E6E73',
          subtle: '#86868B',
        },
        accent: {
          DEFAULT: '#0071E3',
          hover: '#0077ED',
          active: '#0066CC',
          dark: '#2997FF',
        },
      },
    },
  },
  plugins: [],
};
