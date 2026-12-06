import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/recharts/") || id.includes("/node_modules/d3-")) {
            return "charts";
          }
          if (id.includes("/node_modules/react-grid-layout/") || id.includes("/node_modules/react-resizable/")) {
            return "dashboard-layout";
          }
        },
      },
    },
  },
  server: {
    host: "localhost",
    port: 4173,
    strictPort: true,
  },
  preview: {
    host: "localhost",
    port: 4173,
    strictPort: true,
  },
});
