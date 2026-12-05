import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run phone` serves over HTTPS on the local network. Phones only allow
// AudioWorklets on secure (https) pages, and a plain LAN address isn't one.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'phone' ? [basicSsl()] : [],
}));
