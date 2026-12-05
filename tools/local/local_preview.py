"""Finds LOCAL preview: the whole site (buyer, seller and admin) on this computer, with test data.

    local-preview.bat          start everything and open http://localhost:5174
    local-preview-stop.bat     stop the test database (keeps the test data)
    local-preview-reset.bat    wipe the test data and create it fresh
    local-import.bat FILE      run the product importer against the local test database

Everything runs in Docker on this computer. The live Finds database is never contacted:
the Supabase CLI is never linked or pointed at the hosted project, the site is pointed at
http://127.0.0.1:54321, and Edge Function emails go to a local inbox (Mailpit), not to people.
See LOCAL-PREVIEW.md.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STATE = ROOT / '.local-preview'
sys.path.insert(0, str(Path(__file__).resolve().parent))
import seed  # noqa: E402

SITE_PORT = 5174
SITE_URL = f'http://localhost:{SITE_PORT}/'
EXCLUDE = 'studio,imgproxy,logflare,vector,supavisor'
CLI_VERSION = '3.5.0'
# Official Supabase CLI builds from the npm registry, pinned to these exact files.
CLI_PACKAGES = {
    'windows-x64': ('sha512-eGo9tnvL3Fqihy8JfZYMAgyGjKJMqo84hT63+QN4RiwYaF04SD7l4RUrPf9TPozMWtRMvyrNHjb4EeWBv70C5g==',),
    'windows-arm64': ('sha512-qbtoxhFV+LSzHQ1T6v79623blEI9lE0qPMvWAuibPFpievEegkRWMutqgTMJciTZ2wxYuWz+WOob8djTfaJ0uA==',),
    'linux-x64': ('sha512-CtKVw0N6TcChxEzMig2n8VW4n5OTIesb8Drk4GWraTwF0qQ7xIv1ntpazMposrnZVF4FnKghOpE+4LSpOTnLUA==',),
    'linux-arm64': ('sha512-Z2TYsr91brmJPqnGaraFKvV9irFCdqxwQ06fi6CR4m9m5ObMbOhPdy1o+sDfDxGZlufVbtGWLKjamJpI/lnvZg==',),
    'darwin-arm64': ('sha512-cEC9ImsEApiOZn+h3l1lQV/zP9IkQn8TPYRIaGp1ktumLOXYZ8LBszqQoBu0hDaRomzns+2JkwfBLgWrLoHI3w==',),
    'darwin-x64': ('sha512-ypX5J0G7i9AoAUb8c8v5f0tGEp0XFxog/wKhUeXjZkD4Bm7f2lTk8MGbK3f7sKT/g3QWyberIfWEoeRsxueUiw==',),
}
FN_ENV = ROOT / 'supabase' / 'functions' / '.env'
FN_ENV_MARK = '# Written by tools/local/local_preview.py for the LOCAL preview only. Safe to delete.'
# Settings that could point the CLI at a hosted project are removed before every CLI call.
HOSTED_VARS = ('SUPABASE_ACCESS_TOKEN', 'SUPABASE_PROJECT_ID', 'SUPABASE_DB_PASSWORD', 'SUPABASE_PROJECT_REF')


class Stop(Exception):
    """A problem the person can fix; the message says how."""


def say(text=''):
    print(text, flush=True)


# ---------------------------------------------------------------------------
# Safety checks
# ---------------------------------------------------------------------------
def refuse_if_linked():
    ref = ROOT / 'supabase' / '.temp' / 'project-ref'
    if ref.is_file() and ref.read_text(encoding='utf-8').strip():
        raise Stop('This folder is linked to a hosted Supabase project (supabase/.temp/project-ref).\n'
                   '  The local preview refuses to run in a linked folder. Use a fresh copy of the\n'
                   '  repository, or delete the supabase/.temp folder, then try again.')


def require_local(env: dict):
    for key in ('API_URL', 'DB_URL'):
        host = urllib.parse.urlsplit(env.get(key, '')).hostname
        if host not in ('127.0.0.1', 'localhost'):
            raise Stop(f'The test database reported a non-local address for {key}. Stopping to be safe.')


def write_function_env():
    if FN_ENV.exists() and not FN_ENV.read_text(encoding='utf-8').startswith(FN_ENV_MARK):
        raise Stop('supabase/functions/.env already exists and was not written by the local preview.\n'
                   '  It may hold real email settings, which would let test emails reach real people.\n'
                   '  Move it somewhere else, then try again.')
    mail_host = 'inbucket'  # the local Mailpit inbox's name inside Docker
    FN_ENV.write_bytes('\n'.join([
        FN_ENV_MARK,
        f'FINDS_SITE_URL={SITE_URL}',
        f'FINDS_INVITE_REDIRECT={SITE_URL}',
        f'FINDS_SMTP_HOST={mail_host}',
        'FINDS_SMTP_PORT=1025',
        'FINDS_EMAIL_FROM=Finds LOCAL preview <local-preview@finds.test>',
        '']).encode('utf-8'))


# ---------------------------------------------------------------------------
# Docker and the Supabase CLI
# ---------------------------------------------------------------------------
def docker_ready() -> bool:
    try:
        return subprocess.run(['docker', 'info'], capture_output=True, timeout=30).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def ensure_docker():
    if not shutil.which('docker'):
        raise Stop('Docker Desktop is not installed. Install it from https://www.docker.com/products/docker-desktop/\n'
                   '  (free for personal use), start it once, then double-click local-preview.bat again.')
    if docker_ready():
        return
    app = Path(os.environ.get('ProgramFiles', r'C:\Program Files')) / 'Docker' / 'Docker' / 'Docker Desktop.exe'
    if os.name == 'nt' and app.exists():
        say('  Starting Docker Desktop (this can take a minute)...')
        subprocess.Popen([str(app)])
        for _ in range(60):
            time.sleep(3)
            if docker_ready():
                return
    raise Stop('Docker Desktop is not running. Open Docker Desktop, wait until it says "Engine running",\n'
               '  then double-click local-preview.bat again.')


def cli_path() -> Path:
    return STATE / 'bin' / ('supabase.exe' if os.name == 'nt' else 'supabase')


def ensure_cli() -> Path:
    exe = cli_path()
    stamp = STATE / 'bin' / 'version.txt'
    if exe.exists() and stamp.is_file() and stamp.read_text().strip() == CLI_VERSION:
        return exe
    arch = {'amd64': 'x64', 'x86_64': 'x64', 'arm64': 'arm64', 'aarch64': 'arm64'}.get(platform.machine().lower(), '?')
    name = f'{platform.system().lower()}-{arch}'
    if name not in CLI_PACKAGES:
        raise Stop(f'No Supabase CLI build is pinned for this computer ({platform.system()} {platform.machine()}).')
    integrity = CLI_PACKAGES[name][0]
    url = f'https://registry.npmjs.org/@supabase/cli-{name}/-/cli-{name}-{CLI_VERSION}.tgz'
    say(f'  Downloading the Supabase CLI {CLI_VERSION} (about 70 MB, first run only)...')
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'finds-local-preview'}), timeout=120) as r:
            data = r.read()
    except (urllib.error.URLError, OSError) as e:
        raise Stop(f'Could not download the Supabase CLI: {e}. Check your internet connection and try again.')
    digest = 'sha512-' + base64.b64encode(hashlib.sha512(data).digest()).decode()
    if digest != integrity:
        raise Stop('The downloaded Supabase CLI did not match its pinned fingerprint, so it was not used.')
    member = 'package/bin/' + exe.name
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as tar:
        source = tar.extractfile(member)
        if source is None:
            raise Stop('The Supabase CLI download did not contain the program file.')
        exe.parent.mkdir(parents=True, exist_ok=True)
        exe.write_bytes(source.read())
    exe.chmod(0o755)
    stamp.write_text(CLI_VERSION)
    return exe


def cli_env() -> dict:
    env = {k: v for k, v in os.environ.items() if k not in HOSTED_VARS}
    env['SUPABASE_TELEMETRY_DISABLED'] = '1'
    return env


def cli(*args, capture=False, check=True) -> subprocess.CompletedProcess:
    result = subprocess.run([str(cli_path()), *args], cwd=ROOT, env=cli_env(), text=True,
                            capture_output=capture, encoding='utf-8', errors='replace')
    if check and result.returncode:
        detail = (result.stderr or result.stdout or '').strip()[-1500:] if capture else ''
        raise Stop(f'"supabase {" ".join(args)}" failed.' + (f'\n{detail}' if detail else ' See the messages above.'))
    return result


def status_env() -> dict:
    out = cli('status', '-o', 'env', capture=True).stdout
    env = {}
    for line in out.splitlines():
        m = re.match(r'^([A-Z0-9_]+)="?(.*?)"?$', line.strip())
        if m:
            env[m.group(1)] = m.group(2)
    if not env.get('API_URL') or not env.get('ANON_KEY'):
        raise Stop('The local test database did not report its address. Try local-preview-stop.bat, then start again.')
    require_local(env)
    return env


def api(env: dict) -> seed.Api:
    return seed.Api(env['API_URL'], env['ANON_KEY'], env['SERVICE_ROLE_KEY'])


# ---------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------
def prepare() -> dict:
    refuse_if_linked()
    ensure_docker()
    ensure_cli()
    write_function_env()
    say('  Starting the local test database (the first start downloads about 3 GB and can take 10+ minutes)...')
    cli('start', '-x', EXCLUDE)
    cli('migration', 'up')
    env = status_env()
    if not seed.already_seeded(api(env)):
        say('  Creating test data...')
        seed.seed(api(env), log=say)
    return env


def accounts_text(env: dict) -> str:
    rows = [f'    {email:<28} {role}' for role, email, _ in seed.ACCOUNTS]
    return '\n'.join([
        f'  Website:      {SITE_URL}',
        f'  Test emails:  {env.get("MAILPIT_URL") or env.get("INBUCKET_URL") or "http://127.0.0.1:54324"}  (every email the site sends lands here)',
        '',
        f'  Test accounts (password for all: {seed.PASSWORD})',
        *rows,
        '',
        '  Admin and seller dashboards: sign in at ' + SITE_URL + '#/dashboard',
        '  Buyer account: ' + SITE_URL + '#/account',
    ])


def cmd_start(no_browser=False):
    env = prepare()
    say('\n  ================= FINDS LOCAL PREVIEW =================')
    say(accounts_text(env))
    say('  Nothing here touches the live Finds site.')
    say('  To stop: close this window. Then double-click local-preview-stop.bat to free memory.')
    say('  =======================================================\n')
    args = [sys.executable, str(ROOT / 'serve.py'), '--local', '--port', str(SITE_PORT), '--supabase-url', env['API_URL'],
            '--anon-key', env['ANON_KEY'], '--site-dir', str(STATE / 'site')]
    if no_browser:
        args.append('--no-browser')
    try:
        subprocess.run(args, cwd=ROOT)
    except KeyboardInterrupt:
        pass


def cmd_stop():
    refuse_if_linked()
    if not docker_ready():
        say('  Docker is not running, so the test database is already stopped.')
        return
    ensure_cli()
    cli('stop')
    say('  The local test database is stopped. Your test data is kept for next time.')


def cmd_reset(yes=False):
    refuse_if_linked()
    if not yes:
        say('  This deletes ALL local test data (accounts, shops, pieces, orders) and creates it fresh.')
        say('  The live Finds site is not affected.')
        if input('  Type RESET and press Enter to continue: ').strip() != 'RESET':
            say('  Cancelled. Nothing was changed.')
            return
    ensure_docker()
    ensure_cli()
    write_function_env()
    cli('start', '-x', EXCLUDE)
    cli('db', 'reset', '--no-seed')
    env = status_env()
    mail = env.get('MAILPIT_URL')
    if mail:
        try:
            urllib.request.urlopen(urllib.request.Request(mail.rstrip('/') + '/api/v1/messages', method='DELETE'), timeout=10)
        except (urllib.error.URLError, OSError):
            pass
    time.sleep(3)
    say('  Creating test data...')
    seed.seed(api(env), log=say)
    say('  Done. Double-click local-preview.bat to open the site.')


def cmd_import(rest):
    refuse_if_linked()
    if not docker_ready():
        raise Stop('Docker is not running. Start the local preview first (local-preview.bat).')
    ensure_cli()
    env = status_env()
    sys.path.insert(0, str(ROOT / 'tools' / 'importer'))
    os.environ['FINDS_SUPABASE_URL'] = env['API_URL']
    os.environ['FINDS_ANON_KEY'] = env['ANON_KEY']
    os.environ.setdefault('FINDS_ADMIN_EMAIL', 'admin@finds.test')
    os.environ.setdefault('FINDS_ADMIN_PASSWORD', seed.PASSWORD)
    if not rest:
        raise Stop('Drag a product JSON file onto local-import.bat, or run: local-import.bat path\\to\\shop.json')
    import finds_import
    say(f'  Importing into the LOCAL test database ({env["API_URL"]}) as admin@finds.test')
    code = finds_import.main(rest)
    say(f'  Review the pieces at {SITE_URL}#/dashboard/review')
    return code


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    command = argv.pop(0) if argv and not argv[0].startswith('-') and argv[0] in ('start', 'stop', 'reset', 'import', 'status') else 'start'
    try:
        if command == 'start':
            cmd_start(no_browser='--no-browser' in argv)
        elif command == 'stop':
            cmd_stop()
        elif command == 'reset':
            cmd_reset(yes='--yes' in argv)
        elif command == 'import':
            return cmd_import(argv) or 0
        elif command == 'status':
            say(accounts_text(status_env()))
        return 0
    except Stop as e:
        say(f'\n  Stopped: {e}\n')
        return 1
    except RuntimeError as e:
        say(f'\n  Stopped: the test data could not be created: {e}\n  Try local-preview-reset.bat.\n')
        return 1
    except KeyboardInterrupt:
        return 0


if __name__ == '__main__':
    sys.exit(main())
