"""Finds Importer: the admin app. Runs a private server on this computer and
opens the console in its own Edge (or Chrome) window. Sign-in, finance data and
every change go straight from the window to Finds with your own admin login;
this process only serves the screens, picks files and runs photo imports."""
from __future__ import annotations

import contextlib
import io
import json
import mimetypes
import os
import queue
import secrets
import shutil
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))
import finds_import as fi

PORT = int(os.environ.get('FINDS_CONSOLE_PORT') or 47821)
STATIC = {
    '/console/': HERE / 'console',
    '/fonts/': REPO / 'fonts',
    '/images/': REPO / 'images',
    '/assets/': HERE / 'assets',
}
FILES = {'/supabase-client.js': REPO / 'supabase-client.js'}


def data_dir() -> Path:
    base = Path(os.environ.get('LOCALAPPDATA') or os.environ.get('APPDATA') or Path.home() / '.config')
    return base / 'Finds'


def reports_dir() -> Path:
    docs = Path.home() / 'Documents'
    return (docs if docs.is_dir() else Path.home()) / 'Finds import reports'


class Console:
    def __init__(self, url: str, anon: str, site: str):
        self.url, self.anon, self.site = url, anon, site
        self.token = secrets.token_urlsafe(32)
        self.nonce = secrets.token_urlsafe(18)
        self.origin = f'http://127.0.0.1:{PORT}'
        self.last_seen = time.time()
        self.dialogs: queue.Queue = queue.Queue()
        self.import_lock = threading.Lock()
        self.stop = threading.Event()

    def page(self) -> bytes:
        html = (HERE / 'console' / 'index.html').read_text(encoding='utf-8')
        cfg = {'url': self.url, 'anon': self.anon, 'token': self.token, 'site': self.site,
               'local': not self.url.startswith('https://'), 'reports': str(reports_dir())}
        tag = f'<script nonce="{self.nonce}">window.FINDS_CONSOLE = ' + json.dumps(cfg).replace('</', '<\\/') + ';</script>'
        return html.replace('<!--CONFIG-->', tag).encode('utf-8')

    def pick_file(self) -> str:
        answer: queue.Queue = queue.Queue()
        self.dialogs.put(answer)
        return answer.get(timeout=600)

    def run_import(self, body: dict) -> dict:
        path = Path(str(body.get('file') or ''))
        if not path.is_file():
            return {'error': 'Choose the JSON file first.'}
        if not self.import_lock.acquire(blocking=False):
            return {'error': 'Another import is still running.'}
        try:
            finds = fi.Finds(self.url, self.anon)
            finds.token = str(body.get('accessToken') or '')
            finds.expires_at = time.time() + 7 * 24 * 3600
            argv = [str(path), '--shop', str(body.get('shop') or ''), '--report-dir', str(reports_dir())]
            if body.get('dryRun'):
                argv.append('--dry-run')
            if body.get('includeSold'):
                argv.append('--include-sold')
            out = io.StringIO()
            code = 1
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
                try:
                    code = fi.main(argv, finds=finds)
                except SystemExit as e:
                    print(e.code if not isinstance(e.code, int) else 'Stopped.')
                    code = e.code if isinstance(e.code, int) else 1
                except Exception as e:
                    print(f'Import stopped: {e}')
            return {'code': code, 'log': out.getvalue()}
        finally:
            self.import_lock.release()


def make_handler(app: Console):
    class Handler(BaseHTTPRequestHandler):
        server_version = 'Finds'

        def log_message(self, *args):
            pass

        def allowed_host(self) -> bool:
            return self.headers.get('Host') in (f'127.0.0.1:{PORT}', f'localhost:{PORT}')

        def send(self, code: int, body: bytes, kind: str = 'application/json', extra: dict | None = None):
            self.send_response(code)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Referrer-Policy', 'no-referrer')
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def json(self, code: int, payload):
            self.send(code, json.dumps(payload).encode('utf-8'))

        def do_GET(self):
            if not self.allowed_host():
                return self.send(403, b'{}')
            path = self.path.split('?', 1)[0]
            if path == '/api/hello':
                return self.json(200, {'app': 'finds-console'})
            if path in ('/', '/index.html'):
                csp = (f"default-src 'self'; script-src 'self' 'nonce-{app.nonce}'; style-src 'self' 'unsafe-inline'; "
                       f"img-src 'self' data: blob: {app.url} https:; font-src 'self'; connect-src 'self' {app.url} "
                       f"{app.url.replace('http', 'ws', 1)}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
                return self.send(200, app.page(), 'text/html; charset=utf-8', {'Content-Security-Policy': csp, 'X-Frame-Options': 'DENY'})
            target = FILES.get(path)
            if target is None:
                for prefix, folder in STATIC.items():
                    if path.startswith(prefix):
                        candidate = (folder / path[len(prefix):]).resolve()
                        if folder.resolve() in candidate.parents and candidate.is_file():
                            target = candidate
                        break
            if target is None or not target.is_file():
                return self.send(404, b'Not found', 'text/plain')
            kind = mimetypes.guess_type(str(target))[0] or 'application/octet-stream'
            if target.suffix == '.js':
                kind = 'text/javascript; charset=utf-8'
            if target.suffix == '.woff2':
                kind = 'font/woff2'
            self.send(200, target.read_bytes(), kind)

        def do_POST(self):
            if not self.allowed_host() or self.headers.get('X-Finds-Token') != app.token \
                    or self.headers.get('Origin') not in (None, app.origin, f'http://localhost:{PORT}'):
                return self.json(403, {'error': 'Not allowed'})
            try:
                length = min(int(self.headers.get('Content-Length') or 0), 1_000_000)
                body = json.loads(self.rfile.read(length) or b'{}')
            except ValueError:
                return self.json(400, {'error': 'Bad request'})
            path = self.path.split('?', 1)[0]
            app.last_seen = time.time()
            if path == '/api/ping':
                return self.json(200, {'ok': True})
            if path == '/api/pick-file':
                try:
                    chosen = app.pick_file()
                except queue.Empty:
                    chosen = ''
                shop = ''
                if chosen:
                    try:
                        doc = json.loads(Path(chosen).read_text(encoding='utf-8'))
                        shop = doc.get('shop', '') if isinstance(doc, dict) else ''
                    except (OSError, ValueError):
                        pass
                return self.json(200, {'path': chosen, 'shop': shop})
            if path == '/api/import':
                return self.json(200, app.run_import(body))
            if path == '/api/open-reports':
                d = reports_dir()
                d.mkdir(parents=True, exist_ok=True)
                if sys.platform == 'win32':
                    os.startfile(d)
                else:
                    webbrowser.open(d.as_uri())
                return self.json(200, {'ok': True})
            if path == '/api/quit':
                app.stop.set()
                return self.json(200, {'ok': True})
            return self.json(404, {'error': 'Unknown'})
    return Handler


def browser_command(url: str) -> list[str] | None:
    candidates = []
    if sys.platform == 'win32':
        for base in (os.environ.get('PROGRAMFILES(X86)'), os.environ.get('PROGRAMFILES'), os.environ.get('LOCALAPPDATA')):
            if base:
                candidates += [Path(base) / 'Microsoft/Edge/Application/msedge.exe', Path(base) / 'Google/Chrome/Application/chrome.exe']
    else:
        candidates += [Path(p) for p in filter(None, (shutil.which('microsoft-edge'), shutil.which('google-chrome'), shutil.which('chromium')))]
    for exe in candidates:
        if exe.is_file():
            profile = data_dir() / 'console-window'
            profile.mkdir(parents=True, exist_ok=True)
            return [str(exe), f'--app={url}', f'--user-data-dir={profile}', '--no-first-run', '--no-default-browser-check',
                    '--window-size=1440,920', '--disable-features=Translate']
    return None


def open_window(url: str):
    cmd = None if os.environ.get('FINDS_CONSOLE_NO_WINDOW') else browser_command(url)
    if cmd:
        return subprocess.Popen(cmd)
    if not os.environ.get('FINDS_CONSOLE_NO_WINDOW'):
        webbrowser.open(url)
    return None


def already_running() -> bool:
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{PORT}/api/hello', timeout=2) as r:
            return json.load(r).get('app') == 'finds-console'
    except (OSError, ValueError):
        return False


def main():
    cfg = fi.public_config()
    url = os.environ.get('FINDS_SUPABASE_URL') or cfg['url']
    anon = os.environ.get('FINDS_ANON_KEY') or cfg['anon']
    site = os.environ.get('FINDS_SITE_URL') or 'https://alyrayan066.github.io/finds-preview/'
    address = f'http://127.0.0.1:{PORT}/'
    if already_running():
        open_window(address)
        return
    app = Console(url, anon, site)
    server = ThreadingHTTPServer(('127.0.0.1', PORT), make_handler(app))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    window = open_window(address)

    def watch():
        if window is not None:
            window.wait()
            app.stop.set()
            return
        while not app.stop.wait(30):
            if time.time() - app.last_seen > 15 * 60:
                app.stop.set()
    threading.Thread(target=watch, daemon=True).start()

    try:
        import tkinter as tk
        from tkinter import filedialog
        root = tk.Tk()
        root.withdraw()

        def poll():
            if app.stop.is_set():
                root.quit()
                return
            try:
                while True:
                    answer = app.dialogs.get_nowait()
                    root.attributes('-topmost', True)
                    chosen = filedialog.askopenfilename(parent=root, title='Choose the shop’s JSON file',
                                                        filetypes=[('JSON files', '*.json'), ('All files', '*.*')])
                    root.attributes('-topmost', False)
                    answer.put(chosen or '')
            except queue.Empty:
                pass
            root.after(150, poll)
        root.after(150, poll)
        root.mainloop()
    except Exception:
        while not app.stop.wait(1):
            try:
                answer = app.dialogs.get_nowait()
                answer.put('')
            except queue.Empty:
                pass
    server.shutdown()


if __name__ == '__main__':
    try:
        main()
    except Exception:
        log = data_dir() / 'importer-error.log'
        log.parent.mkdir(parents=True, exist_ok=True)
        log.write_text(traceback.format_exc(), encoding='utf-8')
        raise
