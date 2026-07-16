/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f0f4fa',
          100: '#dbe6f3',
          200: '#bccfe6',
          300: '#8eadd6',
          400: '#5a82bf',
          500: '#3a60a3',
          600: '#2c4a87',
          700: '#243d70',
          800: '#1d3159',
          900: '#162746',
        },
      },
    },
  },
  plugins: [],
};
