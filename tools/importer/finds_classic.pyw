"""Finds Importer, classic window (tkinter). The main app is finds_desktop.pyw."""
from __future__ import annotations

import contextlib
import io
import json
import os
import queue
import re
import sys
import threading
import traceback
import urllib.error
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import tkinter as tk
from tkinter import filedialog, messagebox, ttk

import finds_import as fi

INK, INK3, MIST, PAPER, BLUE, BLUE_INK, STAMP, OK = '#1F2226', '#626B73', '#EEF1F2', '#FBFCFC', '#72A0C1', '#2D5B7C', '#C2362C', '#2C7652'
CITIES = ['Cairo', 'Giza', 'Alexandria', 'Dakahlia', 'Red Sea', 'Beheira', 'Fayoum', 'Gharbia', 'Ismailia',
          'Menofia', 'Minya', 'Qalyubia', 'New Valley', 'Suez', 'Aswan', 'Assiut', 'Beni Suef', 'Port Said',
          'Damietta', 'Sharkia', 'South Sinai', 'Kafr El Sheikh', 'Matrouh', 'Luxor', 'Qena', 'North Sinai', 'Sohag']
EMAIL = re.compile(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
DAYS = re.compile(r'^\d+(?:\s*-\s*\d+)?$')
HANDLE = re.compile(r'^[A-Za-z0-9._]{1,30}$')


def instagram_handle(text: str) -> str | None:
    text = text.strip()
    m = re.search(r'instagram\.com/([^/?#\s]+)', text, re.IGNORECASE)
    handle = (m.group(1) if m else text).lstrip('@').strip()
    if not handle:
        return ''
    return handle if HANDLE.match(handle) else None


def settings_file() -> Path:
    base = Path(os.environ.get('APPDATA') or Path.home() / '.config')
    return base / 'Finds' / 'importer.json'


def load_settings() -> dict:
    try:
        return json.loads(settings_file().read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}


def save_settings(data: dict):
    try:
        settings_file().parent.mkdir(parents=True, exist_ok=True)
        settings_file().write_text(json.dumps(data), encoding='utf-8')
    except OSError:
        pass


def reports_dir() -> Path:
    docs = Path.home() / 'Documents'
    return (docs if docs.is_dir() else Path.home()) / 'Finds import reports'


class QueueWriter(io.TextIOBase):
    def __init__(self, q: queue.Queue):
        self.q = q

    def write(self, text):
        if text:
            self.q.put(('log', text))
        return len(text)


class App(tk.Tk):
    def __init__(self):
        super().__init__()
        cfg = fi.public_config()
        self.url = os.environ.get('FINDS_SUPABASE_URL') or cfg['url']
        self.anon = os.environ.get('FINDS_ANON_KEY') or cfg['anon']
        self.local = not self.url.startswith('https://')
        self.settings = load_settings()
        self.finds: fi.Finds | None = None
        self.shops: list[dict] = []
        self.events: queue.Queue = queue.Queue()
        self.busy = False
        self.title('Finds Importer' + (' (LOCAL test)' if self.local else ''))
        self.geometry('760x680')
        self.minsize(640, 560)
        self.configure(bg=MIST)
        try:
            self.icon = tk.PhotoImage(file=str(HERE / 'assets' / 'finds-icon.png'))
            self.iconphoto(True, self.icon)
        except tk.TclError:
            pass
        self.style()
        self.header()
        self.body = tk.Frame(self, bg=MIST)
        self.body.pack(fill='both', expand=True, padx=24, pady=(16, 20))
        self.sign_in_view()
        self.after(100, self.pump)

    def style(self):
        s = ttk.Style(self)
        s.theme_use('clam')
        base = ('Segoe UI', 10) if sys.platform == 'win32' else ('Helvetica', 10)
        self.font, self.bold = base, (base[0], base[1], 'bold')
        self.big = (base[0], 16, 'bold')
        s.configure('.', background=MIST, foreground=INK, font=base)
        s.configure('TFrame', background=MIST)
        s.configure('Card.TFrame', background=PAPER, relief='flat')
        s.configure('TLabel', background=MIST, foreground=INK)
        s.configure('Card.TLabel', background=PAPER)
        s.configure('Hint.TLabel', background=PAPER, foreground=INK3)
        s.configure('Head.TLabel', background=PAPER, font=self.big)
        s.configure('Error.TLabel', background=PAPER, foreground=STAMP)
        s.configure('Good.TLabel', background=PAPER, foreground=OK, font=self.bold)
        s.configure('TCheckbutton', background=PAPER)
        s.configure('TEntry', fieldbackground='white', padding=5)
        s.configure('TCombobox', padding=4)
        s.configure('Primary.TButton', background=BLUE_INK, foreground='white', font=self.bold, padding=(14, 7), borderwidth=0)
        s.map('Primary.TButton', background=[('disabled', '#9DB3C4'), ('active', '#22475F')])
        s.configure('TButton', padding=(10, 5))
        s.configure('TNotebook', background=MIST, borderwidth=0)
        s.configure('TNotebook.Tab', padding=(16, 7), font=self.bold, background='#DCE3E7', foreground=INK3)
        s.map('TNotebook.Tab', background=[('selected', PAPER)], foreground=[('selected', INK)])

    def header(self):
        bar = tk.Frame(self, bg=INK, height=56)
        bar.pack(fill='x')
        try:
            self.logo = tk.PhotoImage(file=str(HERE / 'assets' / 'finds-wordmark.png'))
            tk.Label(bar, image=self.logo, bg=INK).pack(side='left', padx=(22, 10), pady=10)
        except tk.TclError:
            tk.Label(bar, text='finds', fg=BLUE, bg=INK, font=self.big).pack(side='left', padx=22, pady=10)
        tk.Label(bar, text='Importer', fg='#AEB6BD', bg=INK, font=self.bold).pack(side='left')
        where = f'LOCAL test copy  {self.url}' if self.local else 'Live site'
        tk.Label(bar, text=where, fg='#F6C04F' if self.local else '#AEB6BD', bg=INK, font=self.font).pack(side='right', padx=22)

    def clear(self):
        for w in self.body.winfo_children():
            w.destroy()

    def card(self, parent, **pack):
        f = ttk.Frame(parent, style='Card.TFrame', padding=22)
        f.pack(fill='both', expand=True, **pack)
        f.columnconfigure(1, weight=1)
        return f

    def sign_in_view(self):
        self.clear()
        c = self.card(self.body)
        ttk.Label(c, text='Sign in with your Finds admin account', style='Head.TLabel').grid(row=0, column=0, columnspan=2, sticky='w')
        ttk.Label(c, text='Your password isn’t saved. Only admin accounts can use this app.', style='Hint.TLabel').grid(row=1, column=0, columnspan=2, sticky='w', pady=(2, 18))
        self.email_var = tk.StringVar(value=self.settings.get('email', ''))
        self.password_var = tk.StringVar()
        ttk.Label(c, text='Email', style='Card.TLabel').grid(row=2, column=0, sticky='w', pady=6, padx=(0, 14))
        email = ttk.Entry(c, textvariable=self.email_var, width=40)
        email.grid(row=2, column=1, sticky='ew')
        ttk.Label(c, text='Password', style='Card.TLabel').grid(row=3, column=0, sticky='w', pady=6, padx=(0, 14))
        pw = ttk.Entry(c, textvariable=self.password_var, show='•', width=40)
        pw.grid(row=3, column=1, sticky='ew')
        self.signin_btn = ttk.Button(c, text='Sign in', style='Primary.TButton', command=self.do_sign_in)
        self.signin_btn.grid(row=4, column=1, sticky='w', pady=(16, 0))
        self.signin_msg = ttk.Label(c, text='', style='Error.TLabel', wraplength=480)
        self.signin_msg.grid(row=5, column=0, columnspan=2, sticky='w', pady=(12, 0))
        (pw if self.email_var.get() else email).focus_set()
        self.bind('<Return>', lambda e: self.do_sign_in())

    def do_sign_in(self):
        if self.busy:
            return
        email, password = self.email_var.get().strip(), self.password_var.get()
        if not email or not password:
            self.signin_msg.configure(text='Enter your email and password.')
            return
        if not self.url or not self.anon:
            self.signin_msg.configure(text='The Finds address wasn’t found in config.js next to this app.')
            return
        self.signin_msg.configure(text='Signing in…', style='Hint.TLabel')
        self.signin_btn.state(['disabled'])

        def work():
            finds = fi.Finds(self.url, self.anon)
            finds.sign_in(email, password)
            return finds, finds.shops()

        def done(result):
            self.finds, self.shops = result
            self.password_var.set('')
            self.settings['email'] = email
            save_settings(self.settings)
            self.unbind('<Return>')
            self.main_view(email)

        def failed(msg):
            self.signin_btn.state(['!disabled'])
            self.signin_msg.configure(text=msg, style='Error.TLabel')

        self.run(work, done, failed)

    def main_view(self, email):
        self.clear()
        top = ttk.Frame(self.body)
        top.pack(fill='x', pady=(0, 10))
        ttk.Label(top, text=f'Signed in as {email}', foreground=INK3).pack(side='left')
        ttk.Button(top, text='Sign out', command=self.sign_out).pack(side='right')
        nb = ttk.Notebook(self.body)
        nb.pack(fill='both', expand=True)
        self.invite_tab(nb)
        self.link_tab(nb)
        self.import_tab(nb)

    def sign_out(self):
        self.finds, self.shops = None, []
        self.sign_in_view()

    def shop_labels(self):
        return [f'{s["name"]}  ({s["id"]}, {s["status"]})' for s in self.shops]

    def shop_from_label(self, label: str) -> str:
        m = re.search(r'\(([^,()]+), [^()]+\)\s*$', label)
        return m.group(1) if m else label.strip()

    def invite_tab(self, nb):
        outer = ttk.Frame(nb, style='Card.TFrame')
        nb.add(outer, text='Add seller')
        c = ttk.Frame(outer, style='Card.TFrame', padding=22)
        c.pack(fill='both', expand=True)
        c.columnconfigure(1, weight=1)
        ttk.Label(c, text='Invite a new seller', style='Head.TLabel').grid(row=0, column=0, columnspan=3, sticky='w')
        ttk.Label(c, text='Creates their seller login and a hidden draft shop, then gives you a link to send them. '
                          'The link opens Finds, where they choose a password and land in their seller dashboard.',
                  style='Hint.TLabel', wraplength=640, justify='left').grid(row=1, column=0, columnspan=3, sticky='w', pady=(2, 14))
        self.inv_email, self.inv_shop, self.inv_ig, self.inv_other = tk.StringVar(), tk.StringVar(), tk.StringVar(), tk.StringVar()
        for r, (label, var, hint) in enumerate([('Seller’s email', self.inv_email, ''), ('Shop name', self.inv_shop, ''),
                                                ('Instagram', self.inv_ig, '@handle or profile link'),
                                                ('Other cities: days', self.inv_other, 'for example 3-5')], start=2):
            ttk.Label(c, text=label, style='Card.TLabel').grid(row=r, column=0, sticky='w', pady=5, padx=(0, 14))
            ttk.Entry(c, textvariable=var).grid(row=r, column=1, sticky='ew')
            if hint:
                ttk.Label(c, text=hint, style='Hint.TLabel').grid(row=r, column=2, sticky='w', padx=(10, 0))
        ttk.Label(c, text='Delivery times', style='Card.TLabel').grid(row=6, column=0, sticky='nw', pady=(9, 0), padx=(0, 14))
        self.rows_frame = ttk.Frame(c, style='Card.TFrame')
        self.rows_frame.grid(row=6, column=1, columnspan=2, sticky='ew', pady=(5, 0))
        self.delivery_rows: list[tuple[ttk.Frame, tk.StringVar, tk.StringVar]] = []
        self.add_row('Alexandria', '')
        ttk.Button(c, text='Add a city', command=lambda: self.add_row('Cairo', '')).grid(row=7, column=1, sticky='w', pady=(4, 0))
        self.invite_btn = ttk.Button(c, text='Create invite link', style='Primary.TButton', command=self.do_invite)
        self.invite_btn.grid(row=8, column=1, sticky='w', pady=(16, 0))
        self.inv_box = self.link_box(c, 9)

    def link_tab(self, nb):
        outer = ttk.Frame(nb, style='Card.TFrame')
        nb.add(outer, text='New seller link')
        c = ttk.Frame(outer, style='Card.TFrame', padding=22)
        c.pack(fill='both', expand=True)
        c.columnconfigure(0, weight=1)
        ttk.Label(c, text='Seller lost their link, or it expired?', style='Head.TLabel').grid(row=0, column=0, columnspan=2, sticky='w')
        ttk.Label(c, text='Makes a fresh link for a seller you already invited. It opens Finds so they can choose a password. '
                          'Their older links stop working.', style='Hint.TLabel', wraplength=640, justify='left').grid(row=1, column=0, columnspan=2, sticky='w', pady=(2, 14))
        self.regen_shop = tk.StringVar()
        self.regen_box = ttk.Combobox(c, textvariable=self.regen_shop, values=self.shop_labels(), state='readonly')
        self.regen_box.grid(row=2, column=0, sticky='ew')
        self.regen_btn = ttk.Button(c, text='Make a new link', style='Primary.TButton', command=self.do_regenerate)
        self.regen_btn.grid(row=2, column=1, sticky='w', padx=(10, 0))
        self.regen_link = self.link_box(c, 3)

    def link_box(self, parent, row):
        msg = ttk.Label(parent, text='', style='Error.TLabel', wraplength=640, justify='left')
        msg.grid(row=row, column=0, columnspan=3, sticky='w', pady=(12, 0))
        res = ttk.Frame(parent, style='Card.TFrame')
        res.grid(row=row + 1, column=0, columnspan=3, sticky='ew', pady=(6, 0))
        res.columnconfigure(0, weight=1)
        var = tk.StringVar()
        entry = ttk.Entry(res, textvariable=var, state='readonly')
        btn = ttk.Button(res, text='Copy link')
        btn.configure(command=lambda: self.copy_link(var, btn))
        return {'msg': msg, 'var': var, 'entry': entry, 'btn': btn}

    def add_row(self, city, days):
        if len(self.delivery_rows) >= 12:
            return
        f = ttk.Frame(self.rows_frame, style='Card.TFrame')
        f.pack(fill='x', pady=2)
        cv, dv = tk.StringVar(value=city), tk.StringVar(value=days)
        ttk.Combobox(f, textvariable=cv, values=CITIES, state='readonly', width=18).pack(side='left')
        ttk.Entry(f, textvariable=dv, width=8).pack(side='left', padx=8)
        ttk.Label(f, text='days', style='Hint.TLabel').pack(side='left')
        entry = (f, cv, dv)
        ttk.Button(f, text='Remove', command=lambda: self.remove_row(entry)).pack(side='left', padx=10)
        self.delivery_rows.append(entry)

    def remove_row(self, entry):
        entry[0].destroy()
        self.delivery_rows.remove(entry)

    def show_link(self, box, link, text):
        box['var'].set(link)
        box['entry'].grid(row=0, column=0, sticky='ew')
        box['btn'].grid(row=0, column=1, padx=(8, 0))
        self.say(box, text, 'Good.TLabel')

    def say(self, box, text, style='Error.TLabel'):
        box['msg'].configure(text=text, style=style)

    def copy_link(self, var, btn):
        self.clipboard_clear()
        self.clipboard_append(var.get())
        btn.configure(text='Copied')
        self.after(1600, lambda: btn.configure(text='Copy link'))

    def do_invite(self):
        email, name, other = self.inv_email.get().strip().lower(), self.inv_shop.get().strip(), self.inv_other.get().strip()
        deliveries, problems = [], []
        if not EMAIL.match(email):
            problems.append('Enter the seller’s email address.')
        if not name or len(name) > 120:
            problems.append('Enter a shop name (up to 120 characters).')
        handle = instagram_handle(self.inv_ig.get())
        if handle is None:
            problems.append('Instagram handle can only use letters, numbers, dots and underscores (up to 30).')
        if not DAYS.match(other):
            problems.append('Other cities: days needs a number or a range such as 3-5.')
        for _, cv, dv in self.delivery_rows:
            d = dv.get().strip()
            if not d:
                continue
            if not DAYS.match(d):
                problems.append(f'Days for {cv.get()} needs a number or a range such as 1-2.')
            deliveries.append({'city': cv.get(), 'days': d})
        if problems:
            self.say(self.inv_box, '\n'.join(problems))
            return
        if not messagebox.askyesno('Create seller invite?', f'Create a seller login for {email} and a draft shop called “{name}”?'):
            return
        self.invite_btn.state(['disabled'])
        self.say(self.inv_box, 'Creating the invite…', 'Hint.TLabel')

        before = {s['id'] for s in self.shops}

        def work():
            data = self.finds.invite({'email': email, 'shopName': name, 'deliveryTimes': deliveries, 'otherCitiesDays': other, 'sendEmail': False})
            shops = self.finds.shops()
            note = ''
            if handle:
                new = [s for s in shops if s['id'] not in before and s['name'] == name]
                try:
                    if len(new) != 1:
                        raise RuntimeError('the new shop wasn’t found')
                    self.finds.rpc('seller_save_shop', {'p_shop': new[0]['id'], 'p': {
                        'name': name, 'description': '', 'instagram': handle, 'payment_note': '',
                        'delivery_times': deliveries, 'other_cities_days': other}})
                    note = f' Instagram @{handle} is on their shop page.'
                except (RuntimeError, OSError) as e:
                    note = f'\nThe Instagram handle wasn’t saved ({e}). Add it in Admin → Sellers on the website.'
            return data, shops, note

        def done(result):
            data, self.shops, note = result
            self.invite_btn.state(['!disabled'])
            self.refresh_shop_lists()
            self.inv_email.set('')
            self.inv_shop.set('')
            self.inv_ig.set('')
            self.show_link(self.inv_box, data.get('inviteLink', ''), f'Invite ready for {email}. Copy the link and send it to them yourself '
                           '(Instagram or WhatsApp). It works once, and expires if it isn’t used soon. Their shop stays a hidden draft until you set it live.' + note)

        def failed(msg):
            self.invite_btn.state(['!disabled'])
            self.say(self.inv_box, msg)

        self.run(work, done, failed)

    def do_regenerate(self):
        label = self.regen_shop.get()
        if not label:
            self.say(self.regen_link, 'Choose the seller’s shop first.')
            return
        shop_id = self.shop_from_label(label)
        self.regen_btn.state(['disabled'])

        def done(data):
            self.regen_btn.state(['!disabled'])
            self.show_link(self.regen_link, data.get('inviteLink', ''), 'New link ready. Copy it and send it to the seller. Older links stop working.')

        def failed(msg):
            self.regen_btn.state(['!disabled'])
            self.say(self.regen_link, msg)

        self.run(lambda: self.finds.invite({'action': 'regenerate', 'shopId': shop_id}), done, failed)

    def import_tab(self, nb):
        outer = ttk.Frame(nb, style='Card.TFrame')
        nb.add(outer, text='Import pieces')
        c = ttk.Frame(outer, style='Card.TFrame', padding=22)
        c.pack(fill='both', expand=True)
        c.columnconfigure(1, weight=1)
        c.rowconfigure(7, weight=1)
        ttk.Label(c, text='Import a seller’s pieces', style='Head.TLabel').grid(row=0, column=0, columnspan=3, sticky='w')
        ttk.Label(c, text='Imported pieces go live in the shop straight away. A draft shop stays hidden until you set it live.',
                  style='Hint.TLabel').grid(row=1, column=0, columnspan=3, sticky='w', pady=(2, 14))
        self.file_var, self.shop_var = tk.StringVar(), tk.StringVar()
        ttk.Label(c, text='JSON file', style='Card.TLabel').grid(row=2, column=0, sticky='w', pady=5, padx=(0, 14))
        ttk.Entry(c, textvariable=self.file_var).grid(row=2, column=1, sticky='ew')
        ttk.Button(c, text='Choose…', command=self.pick_file).grid(row=2, column=2, padx=(8, 0))
        ttk.Label(c, text='Shop', style='Card.TLabel').grid(row=3, column=0, sticky='w', pady=5, padx=(0, 14))
        self.shop_box = ttk.Combobox(c, textvariable=self.shop_var, values=self.shop_labels(), state='readonly')
        self.shop_box.grid(row=3, column=1, columnspan=2, sticky='ew')
        self.dry_var, self.sold_var = tk.BooleanVar(value=True), tk.BooleanVar(value=False)
        ttk.Checkbutton(c, text='Check only: upload and save nothing', variable=self.dry_var, command=self.label_import).grid(row=4, column=1, sticky='w', pady=(8, 0))
        ttk.Checkbutton(c, text='Include posts that look sold', variable=self.sold_var).grid(row=5, column=1, sticky='w')
        bar = ttk.Frame(c, style='Card.TFrame')
        bar.grid(row=6, column=1, columnspan=2, sticky='w', pady=(12, 10))
        self.import_btn = ttk.Button(bar, text='Check file', style='Primary.TButton', command=self.do_import)
        self.import_btn.pack(side='left')
        ttk.Button(bar, text='Open reports folder', command=self.open_reports).pack(side='left', padx=10)
        self.log = tk.Text(c, height=12, wrap='word', bg='white', fg=INK, relief='flat', font=('Consolas', 9) if sys.platform == 'win32' else ('Courier', 9),
                           highlightthickness=1, highlightbackground='#C9D0D5', padx=10, pady=8, state='disabled')
        self.log.grid(row=7, column=0, columnspan=3, sticky='nsew')

    def label_import(self):
        self.import_btn.configure(text='Check file' if self.dry_var.get() else 'Import pieces')

    def refresh_shop_lists(self):
        labels = self.shop_labels()
        for box in (getattr(self, 'shop_box', None), getattr(self, 'regen_box', None)):
            if box is not None:
                box.configure(values=labels)

    def pick_file(self):
        path = filedialog.askopenfilename(title='Choose the shop’s JSON file', filetypes=[('JSON files', '*.json'), ('All files', '*.*')])
        if not path:
            return
        self.file_var.set(path)
        try:
            doc = json.loads(Path(path).read_text(encoding='utf-8'))
            shop = doc.get('shop') if isinstance(doc, dict) else None
        except (OSError, ValueError):
            shop = None
        if shop:
            match = [label for label, s in zip(self.shop_labels(), self.shops) if s['id'] == shop]
            if match:
                self.shop_var.set(match[0])
            else:
                self.write_log(f'The file names shop “{shop}”, which doesn’t exist yet. Invite the seller first, or choose a shop.\n')

    def write_log(self, text):
        self.log.configure(state='normal')
        self.log.insert('end', text)
        self.log.see('end')
        self.log.configure(state='disabled')

    def open_reports(self):
        d = reports_dir()
        d.mkdir(parents=True, exist_ok=True)
        if sys.platform == 'win32':
            os.startfile(d)
        else:
            webbrowser.open(d.as_uri())

    def do_import(self):
        path, label = self.file_var.get().strip(), self.shop_var.get()
        if not path or not Path(path).is_file():
            self.write_log('Choose the JSON file first.\n')
            return
        if not label:
            self.write_log('Choose the shop to import into.\n')
            return
        dry = self.dry_var.get()
        shop_id = self.shop_from_label(label)
        if not dry and not messagebox.askyesno('Import pieces?', f'Upload the photos and add the pieces to {label.split("  (")[0]}? They go live straight away.'):
            return
        argv = [path, '--shop', shop_id, '--report-dir', str(reports_dir())] + (['--dry-run'] if dry else []) + (['--include-sold'] if self.sold_var.get() else [])
        self.log.configure(state='normal')
        self.log.delete('1.0', 'end')
        self.log.configure(state='disabled')
        self.write_log(('Checking' if dry else 'Importing') + f' {Path(path).name}…\n')
        self.import_btn.state(['disabled'])

        def work():
            writer = QueueWriter(self.events)
            with contextlib.redirect_stdout(writer), contextlib.redirect_stderr(writer):
                return fi.main(argv, finds=self.finds)

        def done(code):
            self.import_btn.state(['!disabled'])
            self.write_log('\nDone.\n' if code == 0 else '\nFinished with problems. See the report.\n')

        def failed(msg):
            self.import_btn.state(['!disabled'])
            self.write_log(f'\n{msg}\n')

        self.run(work, done, failed)

    def run(self, work, done, failed):
        self.busy = True
        self.configure(cursor='watch')

        def target():
            try:
                self.events.put(('done', done, work()))
            except SystemExit as e:
                self.events.put(('fail', failed, str(e.code) if not isinstance(e.code, int) else 'Stopped.'))
            except Exception as e:
                msg = str(e) or e.__class__.__name__
                if isinstance(e, urllib.error.URLError):
                    msg = 'Can’t reach Finds. Check your internet connection and try again.'
                self.events.put(('fail', failed, msg))

        threading.Thread(target=target, daemon=True).start()

    def pump(self):
        try:
            while True:
                kind, *rest = self.events.get_nowait()
                if kind == 'log':
                    self.write_log(rest[0])
                    continue
                self.busy = False
                self.configure(cursor='')
                callback, value = rest
                callback(value)
        except queue.Empty:
            pass
        self.after(100, self.pump)


def main():
    try:
        App().mainloop()
    except Exception:
        log = settings_file().parent / 'importer-error.log'
        try:
            log.parent.mkdir(parents=True, exist_ok=True)
            log.write_text(traceback.format_exc(), encoding='utf-8')
        except OSError:
            pass
        try:
            messagebox.showerror('Finds Importer', f'The app stopped unexpectedly. Details were saved to {log}')
        except tk.TclError:
            pass


if __name__ == '__main__':
    main()
