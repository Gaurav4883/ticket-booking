import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // Send /api calls to the backend, so the browser sees one origin (no CORS).
    proxy: { "/api": "http://localhost:4000" },
  },
});
