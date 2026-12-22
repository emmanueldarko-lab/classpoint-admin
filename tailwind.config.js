/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eff6ff",
          100: "#dbeafe",
          200: "#bfdbfe",
          500: "#2563eb",
          600: "#1d4ed8",
          700: "#1e40af",
          900: "#0f2a5a",
          950: "#0b1f45",
        },
        ink: "#0f172a",
      },
      boxShadow: {
        card: "0 1px 2px rgba(15,42,90,.05), 0 8px 24px rgba(15,42,90,.06)",
      },
      borderRadius: {
        xl: "0.9rem",
      },
    },
  },
  plugins: [],
};
