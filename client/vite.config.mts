import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The oldest browsers that can show the phone layout (its sizes are relative to the table)
  build: { target: ['chrome105', 'edge105', 'firefox110', 'safari16'] },
  // The oldest browsers with what the phone layout needs (sizes relative to the table)
  build: { target: ['chrome105', 'edge105', 'firefox110', 'safari16'] },
  server: {
    port: 5173,
    proxy: {
      '/socket.io': {
        target: 'http://localhost:3001',
        ws: true,
      },
    },
  },
});
