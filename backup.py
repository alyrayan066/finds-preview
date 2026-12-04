"""Private hosted Supabase backup: PostgreSQL custom dump and every file in the product-photos bucket.
Requires pg_dump (and pg_restore, to check the dump) on PATH, matching the server's major version.
Set FINDS_DATABASE_URL, FINDS_SUPABASE_URL and FINDS_SERVICE_ROLE_KEY in your environment.
Never put secrets in a file here. Usage: python backup.py <private backup folder>
"""
import datetime, hashlib, json, os, pathlib, shutil, subprocess, sys, tempfile
import urllib.error, urllib.parse, urllib.request, zipfile

DB=os.getenv('FINDS_DATABASE_URL',''); URL=os.getenv('FINDS_SUPABASE_URL','').rstrip('/')
KEY=os.getenv('FINDS_SERVICE_ROLE_KEY',''); dest=pathlib.Path(sys.argv[1]).expanduser().resolve() if len(sys.argv)>1 else None
BUCKET='product-photos'
if not DB or not URL.startswith('https://') or not KEY or not dest:
    sys.exit('Set FINDS_DATABASE_URL, FINDS_SUPABASE_URL, FINDS_SERVICE_ROLE_KEY and supply a backup directory.')
for tool in ('pg_dump','pg_restore'):
    if not shutil.which(tool): sys.exit(f'Install PostgreSQL {tool} and add it to PATH.')
root=pathlib.Path(__file__).resolve().parent
if dest==root or root in dest.parents: sys.exit('Choose a private backup directory outside the website.')

def libpq_env(url):
    """Connection settings as libpq environment variables, so the password never appears on a
    command line. libpq does not read a postgresql:// URL from PGDATABASE, which is why the old
    version failed."""
    u=urllib.parse.urlsplit(url)
    if u.scheme not in ('postgres','postgresql') or not u.hostname:
        raise ValueError('FINDS_DATABASE_URL must look like postgresql://user:password@host:5432/postgres')
    env={'PGHOST':u.hostname,'PGPORT':str(u.port or 5432),'PGDATABASE':urllib.parse.unquote(u.path.lstrip('/')) or 'postgres'}
    if u.username: env['PGUSER']=urllib.parse.unquote(u.username)
    if u.password: env['PGPASSWORD']=urllib.parse.unquote(u.password)
    names={'sslmode':'PGSSLMODE','sslrootcert':'PGSSLROOTCERT','connect_timeout':'PGCONNECT_TIMEOUT','options':'PGOPTIONS','application_name':'PGAPPNAME'}
    for k,v in urllib.parse.parse_qsl(u.query):
        if k in names: env[names[k]]=v
    env.setdefault('PGSSLMODE','require')
    return env

def scrub(text):
    """Error text without the database URL, password or service key."""
    text=str(text)
    for secret in (DB, KEY, urllib.parse.unquote(urllib.parse.urlsplit(DB).password or '')):
        if secret: text=text.replace(secret,'***')
    return text.strip()[-1500:]

headers={'apikey':KEY,'Authorization':'Bearer '+KEY}
def request(path,body=None):
    h=dict(headers)
    if body is not None: h['Content-Type']='application/json'
    req=urllib.request.Request(URL+path,data=json.dumps(body).encode() if body is not None else None,headers=h)
    try:
        with urllib.request.urlopen(req,timeout=60) as response: return response.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'Storage answered {e.code} for {path}: {scrub(e.read()[:300].decode("utf-8","replace"))}') from None

def list_objects(prefix=''):
    offset=0
    while True:
        items=json.loads(request(f'/storage/v1/object/list/{BUCKET}',{'prefix':prefix,'limit':100,'offset':offset,'sortBy':{'column':'name','order':'asc'}}))
        if not isinstance(items,list): raise RuntimeError('Unexpected storage listing')
        for item in items:
            name=item['name']; path=(prefix+'/' if prefix else '')+name
            if not name or name in ('.','..') or '/' in name or '\\' in name: raise RuntimeError('Unsafe object name')
            if item.get('id') is None: yield from list_objects(path)
            else: yield path, (item.get('metadata') or {}).get('size')
        if len(items)<100: break
        offset+=len(items)

dest.mkdir(parents=True,exist_ok=True)
target=dest/('finds-backup-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S')+'.zip')
partial=target.with_suffix('.partial')
try:
    with tempfile.TemporaryDirectory() as d:
        dump=pathlib.Path(d)/'database.dump'
        env=os.environ.copy(); env.update(libpq_env(DB))
        print('Dumping the database…')
        r=subprocess.run(['pg_dump','--format=custom','--no-owner','--no-acl','--file',str(dump)],env=env,capture_output=True,text=True)
        if r.returncode: raise RuntimeError('pg_dump failed: '+scrub(r.stderr))
        r=subprocess.run(['pg_restore','--list',str(dump)],capture_output=True,text=True)
        entries=sum(1 for line in r.stdout.splitlines() if line and not line.startswith(';'))
        if r.returncode or entries==0: raise RuntimeError('The dump could not be read back: '+scrub(r.stderr))
        print(f'  database dump OK: {entries} entries, {dump.stat().st_size:,} bytes')
        print(f'Downloading {BUCKET}…')
        photos=[]
        with zipfile.ZipFile(partial,'x',compression=zipfile.ZIP_DEFLATED) as out:
            out.write(dump,'database.dump')
            for name, listed in list_objects():
                data=request(f'/storage/v1/object/{BUCKET}/'+urllib.parse.quote(name,safe='/'))
                if listed is not None and int(listed)!=len(data): raise RuntimeError(f'{name}: downloaded {len(data)} bytes, storage lists {listed}')
                out.writestr(f'{BUCKET}/'+name,data)
                photos.append({'name':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
            manifest={'created_utc':target.stem.removeprefix('finds-backup-'),'project_url':URL,'database':{'file':'database.dump','pg_restore_entries':entries,'bytes':dump.stat().st_size},
                      'storage':{'bucket':BUCKET,'files':len(photos),'bytes':sum(p['bytes'] for p in photos),'items':photos}}
            out.writestr('manifest.json',json.dumps(manifest,indent=1))
            out.writestr('README.txt','Sensitive PostgreSQL dump and product photos. Store privately and test restoration.\n'
                         'Restore the database with pg_restore; the photos are under product-photos/ with their storage paths.\n')
        print(f'  storage OK: {len(photos)} files, {manifest["storage"]["bytes"]:,} bytes')
        with zipfile.ZipFile(partial) as z:
            bad=z.testzip()
            if bad: raise RuntimeError(f'Archive check failed at {bad}')
    partial.replace(target)
except Exception as exc:
    partial.unlink(missing_ok=True)
    sys.exit('Backup failed; no completed archive saved.\n'+type(exc).__name__+': '+scrub(exc))
print('Backup created:',target,'\nContains sensitive data. Store privately.')
