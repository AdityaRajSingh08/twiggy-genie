import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // In development the API runs separately. When built, the server serves these files itself.
  server: { proxy: { "/api": "http://localhost:4000" } },
});
