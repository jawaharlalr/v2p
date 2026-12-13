/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/**/*.{js,jsx,ts,tsx}",
    "./public/index.html",
  ],
  theme: {
    extend: {
      colors: {
        orange: {
          50: '#FFF4EC',
          100: '#FFE5D1',
          200: '#FFC89E',
          300: '#FFA463',
          400: '#FD8300',
          500: '#FC5E00',
          600: '#FC5E00',
          700: '#E04D00',
          800: '#B83D00',
          900: '#8F2E00',
          950: '#4D1600',
        },
        slate: {
          50: '#FAFAFA',
          100: '#F4F4F5',
          200: '#E4E4E7',
          300: '#D4D4D8',
          400: '#A1A1AA',
          500: '#71717A',
          600: '#52525B',
          700: '#3F3F46',
          800: '#27272A',
          900: '#111111',
          950: '#09090B',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        glass: '0 8px 32px rgba(17, 17, 17, 0.06)',
        'glass-orange': '0 12px 28px rgba(252, 94, 0, 0.20)',
      },
    },
  },
  plugins: [],
};
