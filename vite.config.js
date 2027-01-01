import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// `base: './'` keeps every asset path relative, so the same build works at
// https://rolyriley.github.io/Curio-Terminal/ (GitHub Pages project site),
// at a custom domain root, or opened from any sub-folder.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('firebase')) return 'firebase';
          if (id.includes('three')) return 'three';
          if (id.includes('force-graph') || id.includes('d3-')) return 'graph';
          if (id.includes('mqtt')) return 'mqtt';
          if (id.includes('@google/genai')) return 'genai';
          if (id.includes('katex')) return 'katex';
          if (
            id.includes('react-markdown')
            || id.includes('remark-')
            || id.includes('rehype-')
            || id.includes('micromark')
            || id.includes('mdast')
            || id.includes('hast')
            || id.includes('unist')
            || id.includes('vfile')
          ) return 'markdown';
          return 'vendor';
        },
      },
    },
  },
});
