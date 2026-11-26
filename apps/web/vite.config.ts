import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API = process.env.API_URL ?? "http://127.0.0.1:4100";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // La API monta sus rutas en la raíz (/salud); la web las pide bajo /api para no chocar con sus rutas.
    proxy: { "/api": { target: API, rewrite: (ruta) => ruta.replace(/^\/api/, "") } },
  },
});
