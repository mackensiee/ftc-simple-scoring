import { defineConfig } from 'vite'
import { lanRelay } from './server/lan-relay.js'

// Listen on all interfaces so devices on the same network can use every page.
const lan = { host: '0.0.0.0', port: 4173, strictPort: true }

export default defineConfig({ plugins: [lanRelay()], server: lan, preview: lan })
