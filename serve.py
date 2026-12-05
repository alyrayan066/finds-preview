"""Local preview of the Finds website, built exactly as GitHub Pages builds it.

    python serve.py              -> http://localhost:5173, changes to live data switched off
    python serve.py --allow-changes   (only if you really mean to change live data)
    python serve.py --port 8080

The site talks to the live Supabase project, so it shows real shops, pieces and accounts.
In the default preview mode a small guard, added only by this server and never published,
blocks every request that would change data: placing or updating orders, saving products
and shops, uploads, sign-ups, password emails and notifications. Browsing, searching and
signing in still work, so you can look around the buyer, seller and admin pages safely.

With --local (used by local-preview.bat) the site talks to the Supabase test stack running in
Docker on this computer instead. The live project is never contacted: config.js is rewritten
to the local address, the browser is told it may only connect to this computer, and a red
LOCAL PREVIEW label is shown on every page.
"""
import argparse, functools, http.server, json, pathlib, re, shutil, socketserver, subprocess, sys, threading, urllib.parse, webbrowser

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


LOCAL_GUARD = r"""<script>
/* Local test preview: added by serve.py --local only, never published. */
(() => {
  const api = __API__;
  const local = u => { try { const h = new URL(u, location.href).hostname; return h === location.hostname || h === '127.0.0.1' || h === 'localhost'; } catch { return false; } };
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!local(url)) return Promise.reject(new TypeError('Local preview: only this computer can be contacted (' + url.split('?')[0] + ')'));
    return original(input, init);
  };
  document.addEventListener('DOMContentLoaded', () => {
    const cfg = window.FINDS_CONFIG || {};
    if (cfg.supabaseUrl !== api) {
      document.body.innerHTML = '<p style="padding:40px;font:600 18px system-ui">Local preview stopped: the site is not pointed at the local test database.</p>';
      return;
    }
    const mark = () => { if (!document.title.startsWith('[LOCAL] ')) document.title = '[LOCAL] ' + document.title; };
    mark();
    new MutationObserver(mark).observe(document.head, {subtree: true, childList: true, characterData: true});
    const note = document.createElement('div');
    note.id = 'local-preview-label';
    note.textContent = 'LOCAL PREVIEW: test data only';
    note.setAttribute('role', 'note');
    note.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483000;padding:8px 14px;border-radius:999px;background:#C2362C;color:#fff;font:700 12px/1.2 system-ui,sans-serif;letter-spacing:.04em;box-shadow:0 10px 30px -12px rgba(0,0,0,.6);pointer-events:none';
    document.body.appendChild(note);
  });
})();
</script>"""


def is_local_url(url):
    parts = urllib.parse.urlsplit(url or '')
    return parts.scheme == 'http' and parts.hostname in ('127.0.0.1', 'localhost') and parts.path in ('', '/')


def local_csp(api):
    origins = {api.rstrip('/')}
    parts = urllib.parse.urlsplit(api)
    for host in ('127.0.0.1', 'localhost'):
        origins.add(f'http://{host}:{parts.port}')
    http_origins = ' '.join(sorted(origins))
    ws_origins = ' '.join(o.replace('http://', 'ws://') for o in sorted(origins))
    return ("connect-src 'self' " + http_origins + ' ' + ws_origins + '; '
            "img-src 'self' data: blob: " + http_origins + ' https://tile.openstreetmap.org; '
            "script-src 'self' 'unsafe-inline'; font-src 'self'; form-action 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'")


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


def prerender(args):
    """Write product and shop pages from the local test database, like the Pages build does from the live one."""
    cmd = [sys.executable, str(ROOT / 'tools' / 'site' / 'prerender.py'), str(SITE), '--site-url', f'http://localhost:{args.port}/',
           '--supabase-url', args.supabase_url, '--anon-key', args.anon_key, '--card-cache', str(ROOT / '.local-preview' / 'og-cache')]
    try:
        import PIL, cairosvg  # noqa: F401
    except ImportError:
        cmd.append('--no-cards')
    if subprocess.run(cmd, cwd=ROOT).returncode:
        sys.exit('Writing product and shop pages failed (see above). Nothing is being served.')


class Handler(http.server.SimpleHTTPRequestHandler):
    guard = True
    local = None  # {'url': ..., 'anon': ...} in --local mode
    site = SITE

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        if self.local:
            self.send_header('Content-Security-Policy', local_csp(self.local['url']))
        super().end_headers()

    def send_text(self, text, kind):
        data = text.encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_page(self, page, status=200):
        html = page.read_text(encoding='utf-8')
        if self.local:
            html = html.replace('<head>', '<head>\n' + LOCAL_GUARD.replace('__API__', json.dumps(self.local['url'])), 1)
        elif self.guard:
            html = html.replace('<head>', '<head>\n' + GUARD, 1)
        data = html.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = urllib.parse.unquote(self.path.split('?', 1)[0].split('#', 1)[0])
        # Every page gets the same guard, including product and shop pages (p/<id>/, s/<id>/) written by
        # tools/site/prerender.py. Unknown addresses get 404.html, as on GitHub Pages.
        target = (self.site / path.lstrip('/')).resolve()
        if self.site.resolve() != target and self.site.resolve() not in target.parents:
            self.send_error(404)
            return
        if target.is_dir():
            target = target / 'index.html'
        if target.suffix == '.html' and target.is_file():
            self.send_page(target)
            return
        if not target.exists() and (self.site / '404.html').is_file() and not re.search(r'\.(js|css|svg|png|jpe?g|webp|woff2|json|xml|txt|ico)$', path):
            self.send_page(self.site / '404.html', 404)
            return
        if path == '/config.js' and self.local:
            text = (self.site / 'config.js').read_text(encoding='utf-8')
            text, n = re.subn(r"supabaseUrl:\s*'[^']*'", 'supabaseUrl: ' + json.dumps(self.local['url']).replace('"', "'"), text)
            text, m = re.subn(r"supabaseAnonKey:\s*'[^']*'", 'supabaseAnonKey: ' + json.dumps(self.local['anon']).replace('"', "'"), text)
            if n != 1 or m != 1:
                self.send_error(500, 'Could not point config.js at the local test database')
                return
            self.send_text(text, 'text/javascript; charset=utf-8')
            return
        super().do_GET()

    def log_message(self, fmt, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description='Preview the Finds website locally.')
    parser.add_argument('--port', type=int, default=5173)
    parser.add_argument('--allow-changes', action='store_true', help='Let the preview change live data (orders, products, shops).')
    parser.add_argument('--no-browser', action='store_true', help="Don't open a browser window.")
    parser.add_argument('--local', action='store_true', help='Use the local Supabase test stack (see LOCAL-PREVIEW.md).')
    parser.add_argument('--supabase-url', help='with --local: the local API address, e.g. http://127.0.0.1:54321')
    parser.add_argument('--anon-key', help='with --local: the local public (anon) key')
    parser.add_argument('--site-dir', type=pathlib.Path, help='serve a copy of the built site from this folder')
    args = parser.parse_args()
    if args.local and (not is_local_url(args.supabase_url) or not args.anon_key):
        sys.exit('--local needs --supabase-url pointing at this computer (http://127.0.0.1:...) and --anon-key.')
    build()
    if args.local:
        prerender(args)
    site = SITE
    if args.site_dir:
        if args.site_dir.exists():
            shutil.rmtree(args.site_dir)
        shutil.copytree(SITE, args.site_dir)
        site = args.site_dir
    Handler.guard = not args.allow_changes
    Handler.site = site
    if args.local:
        Handler.local = {'url': args.supabase_url.rstrip('/'), 'anon': args.anon_key}
    handler = functools.partial(Handler, directory=str(site))
    socketserver.TCPServer.allow_reuse_address = True
    try:
        server = socketserver.ThreadingTCPServer(('127.0.0.1', args.port), handler)
    except OSError:
        sys.exit(f'Port {args.port} is busy. Close the other preview window, or run: python serve.py --port 5174')
    url = f'http://localhost:{args.port}/'
    print(f'\n  Finds preview is running at {url}')
    if args.local:
        print('  Using the LOCAL test database. The live Finds site is never contacted.')
    else:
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
