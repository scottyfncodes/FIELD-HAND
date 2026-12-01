import { defineConfig } from "vite";

export default defineConfig({
  // three.js is one ~150 KB (gzip) chunk on purpose: cached separately from the game code.
  build: {
    chunkSizeWarningLimit: 700,
    target: "es2022",
    sourcemap: true,
    rollupOptions: { output: { manualChunks: (id) => (id.includes("node_modules/three") ? "three" : undefined) } },
  },
});
