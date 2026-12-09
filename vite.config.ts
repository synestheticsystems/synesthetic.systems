import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

declare const process: { env: Record<string, string | undefined> }

// https://vitejs.dev/config/
export default defineConfig(async () => {
  const keyPath = process.env.VITE_TLS_KEY
  const certPath = process.env.VITE_TLS_CERT
  let https: { key: string; cert: string } | undefined
  if (keyPath && certPath) {
    const fsSpec = 'node:fs'
    const fs = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync(path: string, encoding: 'utf8'): string
    }
    https = {
      key: fs.readFileSync(keyPath, 'utf8'),
      cert: fs.readFileSync(certPath, 'utf8'),
    }
  }
  return {
    plugins: [react()],
    server: https ? { https } : undefined,
  }
})
