import { businessServer } from './businessServer';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [businessServer, react(), tailwindcss()],
  server: {
    port: 5173,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.business-data/**'] },
    watch: { ignored: ['**/.business-data/**'] },
    open: false,
  },
});
