import { createServer, type Server } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'

/**
 * Serves the built renderer on http://127.0.0.1:<port>.
 * Why: the YouTube embed needs a real http(s) origin + Referer (file:// gets error 153),
 * and IndexedDB data is tied to the origin, so the port is fixed.
 */
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm'
}

// The self-test copy uses its own port so it can run beside the installed app.
export const RENDERER_PORT = process.env['LYRICFLOW_SELFTEST'] ? 47823 : 47822

export function startStaticServer(root: string, port = RENDERER_PORT): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/')
    let filePath = normalize(join(root, urlPath === '/' ? 'index.html' : urlPath))
    if (!filePath.startsWith(normalize(root) + sep) && filePath !== normalize(root)) {
      res.writeHead(403).end()
      return
    }
    try {
      if (statSync(filePath).isDirectory()) filePath = join(filePath, 'index.html')
    } catch {
      filePath = join(root, 'index.html') // SPA fallback
    }
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache'
    })
    createReadStream(filePath)
      .on('error', () => res.end())
      .pipe(res)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${port}`, server }))
  })
}
