import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "API_");

  return {
    plugins: [react()],
    server: {
      // Send /api calls to the backend, so the browser sees one origin (no CORS).
      proxy: { "/api": env.API_URL ?? "http://localhost:4000" },
    },
  };
});
