"""Run with Node 24, git history, npm ci and Playwright Chromium. No external I/O."""
import http.client
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LIVE = '2ad3b6fdb4783e0ba949fb31a82cd50b7e532e34'


class Host:
    def __init__(self, directory):
        # No fetch, ref switch or generated files in the working tree.
        data = subprocess.check_output(['git', 'archive', '--format=zip', LIVE], cwd=ROOT)
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            assert json.loads(archive.read('package-lock.json')) == json.loads((ROOT / 'package-lock.json').read_bytes())
            archive.extractall(directory)
        self.proc = subprocess.Popen(['node', 'tests/upgrade_host.cjs', directory], cwd=ROOT,
            env=dict(os.environ, NODE_PATH=str(ROOT / 'node_modules'), SWEEP_MOCK=''),
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def step(self, op, **fields):
        print(json.dumps(dict(op=op, **fields)), file=self.proc.stdin, flush=True)
        for line in self.proc.stdout:
            if line.startswith('STEP '):
                return json.loads(line[5:])
        raise RuntimeError('Upgrade fixture exited during '+op)

    def start(self, version):
        server = self.step('start', version=version)
        self.port, self.name = server['port'], server['host']
        self.origin = 'https://' + self.name

    def close(self):
        self.proc.stdin.close()
        assert self.proc.wait(timeout=10) == 0


class Device:
    def __init__(self, host, browser, width):
        self.host, self.ops, self.errors = host, [], []
        self.page = browser.new_page(viewport=dict(width=width, height=844), service_workers='block')
        self.page.set_default_timeout(6000)
        self.page.context.route('**/*', self.bridge)
        self.page.on('pageerror', lambda exc: self.errors.append(str(exc)))
        # Step each tab's ordinary status poll explicitly at the deploy boundaries.
        self.page.add_init_script("""const interval = window.setInterval
            window.setInterval = (fn,ms,...args)=>ms===5000 && fn.name==='sync'
                ? 0 : interval(fn,ms,...args)""")

    def bridge(self, route):
        req = route.request
        path = req.url.removeprefix(self.host.origin)
        if (req.method, path) not in [('GET','/'),('POST','/floor')]:
            self.errors.append('unexpected browser request')
            return route.abort()
        op = req.post_data_json['op'] if path=='/floor' else 'page'
        if op not in ('page','login','session','select','read','edit','restoreMap','replay','erase'):
            self.errors.append('unexpected operation')
            return route.abort()
        headers = {'host':self.host.name,'x-forwarded-proto':'https'}
        headers.update({k:v for k,v in req.all_headers().items() if k in ('cookie','origin','content-type')})
        conn = http.client.HTTPConnection('127.0.0.1', self.host.port, timeout=10)
        try:
            conn.request(req.method, path, req.post_data_buffer, headers)
            response = conn.getresponse()
            data = response.read()
            self.ops.append((op,response.status))
            route.fulfill(status=response.status, headers={k:v for k,v in response.getheaders()
                if k.lower() not in ('transfer-encoding','content-length','connection')}, body=data)
        finally:
            conn.close()

    def load(self, login=False, revoked=False):
        before = len(self.ops)
        self.page.goto(self.host.origin+'/')
        if revoked:
            self.page.wait_for_selector('#signin')
            assert self.ops[before:]==[('page',200),('session',200)]
            assert not any(c['name']=='__Host-sweep' for c in self.page.context.cookies())
        if login:
            self.page.wait_for_selector('#signin')
            self.page.evaluate("""boot({op:'login',country:'ca',email:'owner@example.invalid',
                password:'synthetic-password',remember:true})""")
        self.page.wait_for_selector('main:not([hidden])')
        self.ready()
        session = self.ops[before:]
        assert session.count(('session',200))==1 and session.count(('login',200))==int(login),session
        assert (('select',200) in session or ('restoreMap',200) in session) and ('read',200) in session,session
        assert any(c['name']=='__Host-sweep' and c['httpOnly'] and c['secure'] and c['expires']>0
                   for c in self.page.context.cookies())
        assert not self.errors,self.errors

    def ready(self):
        assert self.page.evaluate("""async()=>{
            for(let n=0;n<250;n++){
                if(!reading && !main.hidden && !!tabBinding)return true
                await new Promise(resolve=>setTimeout(resolve,20))
            }
            return false
        }"""),self.ops

    def sync(self):
        self.page.evaluate('sync()')
        self.ready()
        assert not self.errors,self.errors

    def edit(self, room, value):
        before = len(self.ops)
        self.page.evaluate('([id,value])=>change(id,value)',[room,value])
        assert self.ops[before:]==[('edit',200)],self.ops[before:]
        assert not self.errors,self.errors

    def snapshot(self):
        backup = self.page.evaluate('localStorage.getItem(cacheKey)')
        assert backup
        return self.host.step('snapshot',backup=backup)

    def replay(self, run):
        return self.page.evaluate("""async run=>{
            const result=await api({op:'replay',run})
            return result.replay.points
        }""", run)

    def lists(self):
        return self.page.evaluate("""async()=>{
            const r=await api({op:'read'})
            return [r.history.map(h=>h.at),r.replays]
        }""")


def rehearse(host, browser):
    phone, desktop = Device(host, browser, 390), Device(host, browser, 1366)
    devices = [phone, desktop]
    edits = {'1': dict(names=['Library','Desk'],axis='x',percent=37),
             '2': dict(names=['Hall'])}
    cells = {}

    def verify(stage, history=0, paths=0, more=False):
        # Check actual stored data, independent of what either page can display.
        cloud = host.step('snapshot')
        if more:
            assert len(cloud['cells']) > len(cells), stage
            assert cells.items() <= cloud['cells'].items(), stage
            cells.update(cloud['cells'])
        assert cloud == dict(edits=edits, cells=cells, history=history, paths=paths), stage
        for device in devices:
            assert device.snapshot()==cloud, stage
            assert device.page.evaluate('floor.edits')==edits, stage
            assert not device.errors,device.errors
            # The old renderer handles the simple split but cannot draw later multi-area cuts.
            sizes = device.page.evaluate('floor.rooms.map(r=>pieces(r,floor.edits[r.room]).map(area))')
            assert sizes[:2] == [[1.48,2.52],[4]], stage
            if '3' in edits and device.page.locator('#language').count():
                assert sizes[2] == [1.8,0.88,1.32], stage
        print(stage, len(cells), 'coverage cells,', history, 'history rows,', paths, 'stored paths')

    def restart(version):
        host.start(version)
        for device in devices:
            device.load()
            assert bool(device.page.locator('#language').count()) == (version=='candidate')

    # The old release creates all the data, including the two independent remembered sessions.
    phone.load(login=True)
    host.step('draw')
    phone.sync()
    phone.edit('1', edits['1'])
    host.step('drive')
    phone.sync()
    phone.edit('2', edits['2'])
    desktop.load(login=True)
    verify('live', more=True)

    # Leave the old desktop tab running. It must recover its own binding on the first
    # poll and then be unable to flatten the phone's newer split, even at a fresh revision.
    host.start('candidate')
    phone.load()
    assert phone.snapshot()==host.step('snapshot')
    assert phone.page.evaluate('floor.edits')==edits
    edits['3'] = dict(names=['Sofa','Table','Door'],cuts=[
        dict(part=0,axis='x',percent=45),dict(part=1,axis='y',percent=60)])
    phone.edit('3', edits['3'])
    before = len(desktop.ops)
    desktop.sync()
    assert desktop.ops[before:]==[('read',401),('session',200),('select',200)]
    desktop.sync()
    assert desktop.page.evaluate('floor.edits')==edits
    assert not desktop.page.locator('#language').count()
    before = len(desktop.ops)
    desktop.page.evaluate("""async()=>{
        edit(floor.rooms.find(r=>r.room==='3'))
        $('first').value='This must not replace the split'
        await $('save').onclick()
    }""")
    assert desktop.ops[before:]==[('edit',409)]
    assert 'map changed' in desktop.page.text_content('#notice').lower()
    verify('old page after deploy')

    desktop.load()
    edits['2'] = dict(names=['Entry'])
    desktop.edit('2', edits['2'])
    phone.sync()
    verify('two current devices')
    host.step('drive')
    phone.sync()
    edits['2'] = dict(names=['Landing'])
    phone.edit('2', edits['2'])
    desktop.sync()
    verify('candidate cleaning', history=1, paths=1, more=True)
    history, replays = phone.lists()
    assert len(history)==1 and replays==history
    run = history[0]
    points = desktop.replay(run)
    assert len(points)>=60 and phone.page.locator('.replayRun').count()==1

    # The list is lost on rollback, but a path can outlive its history entry.
    restart('live')
    verify('rollback',paths=1)
    edits['2'] = dict(names=['Lobby'])
    phone.edit('2',edits['2'])
    desktop.sync()
    verify('old edit in another room',paths=1)
    restart('candidate')
    verify('forward again',paths=1)
    assert desktop.lists()==[[],[run]]
    assert desktop.page.locator('.replayRun').count()==0
    assert desktop.replay(run)==points

    # A new old-version recording replaces that grid. Keep every previous coverage cell.
    restart('live')
    host.step('drive')
    for device in devices:
        device.sync()
    verify('cleaning after rollback',more=True)
    restart('candidate')
    verify('forward after cleaning')
    assert phone.lists()==[[],[]]
    phone.page.evaluate("run=>api({op:'replay',run}).catch(()=>null)",run)
    assert phone.ops[-1]==('replay',404)

    # Destructive on the simulated archive only. Leave the second device offline.
    assert phone.page.evaluate("async()=>(await api({op:'erase',confirm:true})).erased")
    assert host.step('snapshot') is None
    host.start('live')
    desktop.load()
    desktop.sync()
    revived = host.step('snapshot')
    assert revived==desktop.snapshot()==dict(edits=edits,cells=cells,history=0,paths=0)
    host.start('candidate')
    desktop.load(login=True,revoked=True)
    assert desktop.page.evaluate('floor.edits')==edits
    assert desktop.snapshot()==revived
    assert not desktop.errors and not phone.errors
    host.step('check')
    print('Deletion undone on rollback. Forward rejected the old login but the restored map remained.')


if __name__=='__main__':
    if not __debug__:
        raise SystemExit('Run without -O so all checks execute.')
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as p:
        host = Host(directory)
        try:
            host.start('live')
            browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
            rehearse(host,browser)
            browser.close()
        finally:
            host.close()
