"""Private hosted Supabase backup: PostgreSQL custom dump and product photos.
Requires pg_dump on PATH; set FINDS_DATABASE_URL, FINDS_SUPABASE_URL and
FINDS_SERVICE_ROLE_KEY in your environment. Never put secrets in a file here.
"""
import datetime, json, os, pathlib, shutil, subprocess, sys, tempfile
import urllib.error, urllib.parse, urllib.request, zipfile

DB=os.getenv('FINDS_DATABASE_URL'); URL=os.getenv('FINDS_SUPABASE_URL','').rstrip('/')
KEY=os.getenv('FINDS_SERVICE_ROLE_KEY'); dest=pathlib.Path(sys.argv[1]).expanduser().resolve() if len(sys.argv)>1 else None
if not DB or not URL.startswith('https://') or not KEY or not dest:
    sys.exit('Set FINDS_DATABASE_URL, FINDS_SUPABASE_URL, FINDS_SERVICE_ROLE_KEY and supply a backup directory.')
if not shutil.which('pg_dump'): sys.exit('Install PostgreSQL pg_dump and add it to PATH.')
root=pathlib.Path(__file__).resolve().parent
if dest==root or root in dest.parents: sys.exit('Choose a private backup directory outside the website.')
dest.mkdir(parents=True,exist_ok=True)
target=dest/('finds-backup-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S')+'.zip')
headers={'apikey':KEY,'Authorization':'Bearer '+KEY}
def request(path,body=None):
    h=dict(headers)
    if body is not None: h['Content-Type']='application/json'
    req=urllib.request.Request(URL+path,data=json.dumps(body).encode() if body is not None else None,headers=h)
    with urllib.request.urlopen(req,timeout=45) as response: return response.read()
def list_objects(prefix=''):
    offset=0
    while True:
        items=json.loads(request('/storage/v1/object/list/product-photos',{'prefix':prefix,'limit':100,'offset':offset,'sortBy':{'column':'name','order':'asc'}}))
        if not isinstance(items,list): raise RuntimeError('Unexpected storage listing')
        for item in items:
            name=item['name']; path=(prefix+'/' if prefix else '')+name
            if not name or name in ('.','..') or '/' in name or '\\' in name: raise RuntimeError('Unsafe object name')
            if item.get('id') is None: yield from list_objects(path)
            else: yield path
        if len(items)<100: break
        offset+=len(items)
partial=target.with_suffix('.partial')
try:
    with tempfile.TemporaryDirectory() as d:
        dump=pathlib.Path(d)/'database.dump'
        # libpq gets the URL via environment, not command line, to avoid process-list exposure.
        env=os.environ.copy(); env['PGDATABASE']=DB
        r=subprocess.run(['pg_dump','--format=custom','--no-owner','--no-acl','--file',str(dump)],env=env,capture_output=True)
        if r.returncode: raise RuntimeError('Database dump failed; check pg_dump, access and database URL.')
        with zipfile.ZipFile(partial,'x',compression=zipfile.ZIP_DEFLATED) as out:
            out.write(dump,'database.dump')
            for name in list_objects():
                out.writestr('photos/'+name,request('/storage/v1/object/product-photos/'+urllib.parse.quote(name,safe='/')))
            out.writestr('README.txt','Sensitive PostgreSQL dump and product photos. Store privately and test restoration.\n')
    partial.replace(target)
except Exception as exc:
    partial.unlink(missing_ok=True)
    sys.exit('Backup failed; no completed archive saved. '+type(exc).__name__)
print('Backup created:',target,'\nContains sensitive data. Store privately.')
