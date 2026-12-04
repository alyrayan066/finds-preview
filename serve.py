"""Local preview of the Finds website, built exactly as GitHub Pages builds it.

    python serve.py              -> http://localhost:5173, changes to live data switched off
    python serve.py --allow-changes   (only if you really mean to change live data)
    python serve.py --port 8080

The site talks to the live Supabase project, so it shows real shops, pieces and accounts.
In the default preview mode a small guard, added only by this server and never published,
blocks every request that would change data: placing or updating orders, saving products
and shops, uploads, sign-ups, password emails and notifications. Browsing, searching and
signing in still work, so you can look around the buyer, seller and admin pages safely.
"""
import argparse, functools, http.server, pathlib, re, shutil, socketserver, subprocess, sys, threading, webbrowser

ROOT = pathlib.Path(__file__).resolve().parent
SITE = ROOT / '_site'

GUARD = r"""<script>
/* Local preview guard: added by serve.py only, never published. Blocks writes to live data. */
(() => {
  const readRpc = new Set(['buyer_orders','admin_accounts','admin_status_log','finds_commission_balances','finds_system_check','ensure_buyer_profile']);
  const readFn = {orders: new Set(['track']), 'invite-seller': new Set(['sender-status'])};
  const blocked = 'Preview mode: changes to live data are switched off on this computer.';
  const original = window.fetch.bind(window);
  async function allowed(input, init) {
    const req = input instanceof Request ? input : null;
    const url = new URL(req ? req.url : String(input), location.href);
    const method = String((init && init.method) || (req && req.method) || 'GET').toUpperCase();
    if (!/\.supabase\.co$/.test(url.hostname)) return true;
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
    const path = url.pathname;
    if (path === '/auth/v1/token' || path === '/auth/v1/logout') return true;
    if (path.startsWith('/rest/v1/rpc/')) return readRpc.has(path.slice(13));
    if (path.startsWith('/storage/v1/object/list/')) return true;
    const fn = path.match(/^\/functions\/v1\/([^/]+)$/);
    if (fn && readFn[fn[1]]) {
      let body = init && init.body;
      if (body == null && req) body = await req.clone().text();
      try { return readFn[fn[1]].has(JSON.parse(String(body)).action); } catch { return false; }
    }
    return false;
  }
  window.fetch = async (input, init) => {
    if (await allowed(input, init)) return original(input, init);
    console.info('[preview] blocked', (init && init.method) || 'POST', String(input instanceof Request ? input.url : input).split('?')[0]);
    const body = JSON.stringify({message: blocked, error: blocked, msg: blocked, error_description: blocked, code: 'PREVIEW_READ_ONLY'});
    return new Response(body, {status: 403, headers: {'Content-Type': 'application/json'}});
  };
  window.addEventListener('DOMContentLoaded', () => {
    const note = document.createElement('div');
    note.textContent = 'Local preview: changes to live data are switched off';
    note.setAttribute('role', 'note');
    note.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:95;opacity:.92;padding:8px 14px;border-radius:999px;background:#94600F;color:#fff;font:600 12px/1.2 system-ui,sans-serif;box-shadow:0 10px 30px -12px rgba(0,0,0,.5);pointer-events:none';
    document.body.appendChild(note);
  });
})();
</script>"""


def build():
    """Run the build step from .github/workflows/pages.yml, unchanged, into _site/."""
    workflow = (ROOT / '.github' / 'workflows' / 'pages.yml').read_text(encoding='utf-8')
    match = re.search(r"python - <<'PY'\n(.*?)\n\s*PY\n", workflow, re.S)
    if not match:
        sys.exit('Could not find the build step in .github/workflows/pages.yml')
    lines = match.group(1).split('\n')
    indent = min(len(l) - len(l.lstrip()) for l in lines if l.strip())
    code = '\n'.join(l[indent:] for l in lines)
    if SITE.exists():
        shutil.rmtree(SITE)
    result = subprocess.run([sys.executable, '-c', code], cwd=ROOT)
    if result.returncode:
        sys.exit('The site build failed (see above). Nothing is being served.')


class Handler(http.server.SimpleHTTPRequestHandler):
    guard = True

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        path = self.path.split('?', 1)[0].split('#', 1)[0]
        if path in ('/', '/index.html'):
            html = (SITE / 'index.html').read_text(encoding='utf-8')
            if self.guard:
                html = html.replace('<head>', '<head>\n' + GUARD, 1)
            data = html.encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        super().do_GET()

    def log_message(self, fmt, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description='Preview the Finds website locally.')
    parser.add_argument('--port', type=int, default=5173)
    parser.add_argument('--allow-changes', action='store_true', help='Let the preview change live data (orders, products, shops).')
    parser.add_argument('--no-browser', action='store_true', help="Don't open a browser window.")
    args = parser.parse_args()
    build()
    Handler.guard = not args.allow_changes
    handler = functools.partial(Handler, directory=str(SITE))
    socketserver.TCPServer.allow_reuse_address = True
    try:
        server = socketserver.ThreadingTCPServer(('127.0.0.1', args.port), handler)
    except OSError:
        sys.exit(f'Port {args.port} is busy. Close the other preview window, or run: python serve.py --port 5174')
    url = f'http://localhost:{args.port}/'
    print(f'\n  Finds preview is running at {url}')
    print('  Changes to live data are ' + ('ALLOWED. Be careful.' if args.allow_changes else 'switched off (safe to click around).'))
    print('  Press Ctrl+C in this window to stop.\n')
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n  Preview stopped.')
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
