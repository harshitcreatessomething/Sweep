"""Notices in a real browser with the real server and service worker. The Cube, the archive
and the push service are simulated. Nothing leaves this computer."""
import atexit
from pathlib import Path
import json
import os
import subprocess
import urllib.request
from playwright.sync_api import sync_playwright

SHOTS = os.getenv('SHOTS', '/tmp')
IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
# A stand-in for the browser's push client, which would call a real service. It keeps its
# subscription in site data, as a browser does. Registration and worker stay real.
STUB = """(()=>{
 const subs=%s,get=k=>JSON.parse(localStorage.getItem(k)||'null'),put=(k,v)=>localStorage.setItem(k,JSON.stringify(v))
 window.calls=[]
 const wrap=json=>json&&{endpoint:json.endpoint,toJSON:()=>json,async unsubscribe(){calls.push('unsubscribe');put('stub.sub',null);return true}}
 PushManager.prototype.getSubscription=async()=>wrap(get('stub.sub'))
 PushManager.prototype.subscribe=async function(o){
  calls.push('subscribe')
  if(!o.userVisibleOnly||o.applicationServerKey.length!==65||o.applicationServerKey[0]!==4)throw Error('options')
  if(get('stub.fail'))throw new DOMException('no','AbortError')
  const n=get('stub.n')||0;put('stub.n',n+1);put('stub.sub',subs[n]);return wrap(subs[n])
 }
 Object.defineProperty(Notification,'permission',{get:()=>get('stub.permission')||'default'})
 Notification.requestPermission=async()=>{calls.push('ask');const a=get('stub.answer')||'granted';if(a!=='default')put('stub.permission',a);return a}
})()"""


class Server:
    def __init__(self, *args):
        self.proc = subprocess.Popen(['node', 'tests/notice-server.cjs', *args], stdout=subprocess.PIPE, text=True)
        atexit.register(self.proc.kill)
        for line in self.proc.stdout:
            if line.startswith('{"site"'):
                break
        self.info = json.loads(line)
        self.url = f"http://localhost:{self.info['site']}"

    def job(self, name, **more):
        body = json.dumps(dict(job=name, **more)).encode()
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        return json.loads(opener.open(f"http://127.0.0.1:{self.info['control']}/", body).read())

    def run(self):
        for state, dock in [('idle', True), ('clean', False), ('clean', False), ('idle', True)]:
            log = self.job('see', state=state, dock=dock)
        return log


def open_page(browser, server, width, subs, **options):
    context = browser.new_context(viewport=dict(width=width, height=800), **options)
    context.grant_permissions(['notifications'], origin=server.url)
    page = context.new_page()
    page.set_default_timeout(8000)
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    page.on('console', lambda m: 'Content Security' in m.text and page.errors.append(m.text))
    page.requests = []
    context.on('request', lambda r: page.requests.append(r.url))
    if subs is not None:
        page.add_init_script(STUB % json.dumps(subs))
    return page


def sign_in(page, server):
    page.goto(server.url + '/')
    page.fill('[name=email]', 'owner@example.invalid')
    page.fill('[name=password]', 'synthetic-password')
    page.fill('[name=country]', 'CA')
    page.click('#signin .primary')
    page.wait_for_selector('#tabs', state='visible')
    server.job('draw')
    checks(page)


def checks(page):
    page.locator('#tabs button', has_text='Checks').click()


def until(page, expression, arg=None):
    # Not wait_for_function, which needs eval. The page's real content policy forbids that.
    for _ in range(160):
        if expression.startswith('t=>') and page.evaluate(expression, arg) or not expression.startswith('t=>') and page.evaluate(f'()=>{expression}'):
            return
        page.wait_for_timeout(50)
    raise AssertionError((expression, arg, page.inner_text('#notices'), page.errors))


def state(page, text):
    until(page, "t=>document.querySelector('#noticeState').textContent===t", arg=text)


def note(page, text):
    until(page, "t=>document.querySelector('#noticeNote').textContent.includes(t)", arg=text)


def layout(page, width):
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), (width, 'overflow')
    for box in page.eval_on_selector_all('#notices button,#notices label', 'els=>els.filter(e=>e.offsetParent).map(e=>[e.id,e.getBoundingClientRect().height,e.getBoundingClientRect().right])'):
        assert box[1] >= 44 and box[2] <= width, (width, box)
    sizes = page.eval_on_selector_all('#notices *', 'els=>els.filter(e=>e.offsetParent&&e.textContent.trim()).map(e=>parseFloat(getComputedStyle(e).fontSize))')
    assert min(sizes) >= 13, sizes


def full(browser, server, width, subs):
    page = open_page(browser, server, width, subs)
    sign_in(page, server)
    state(page, 'Off on this device')
    assert page.evaluate('calls') == [], 'nothing is asked before a tap'
    assert page.evaluate('navigator.serviceWorker.getRegistrations().then(r=>r.length)') == 0
    text = page.inner_text('#notices')
    assert 'can be missed' in text and '15 minutes' in text and 'Run checks' in text, text
    assert not page.is_visible('#noticeTest')
    layout(page, width)
    page.screenshot(path=f'{SHOTS}/notices-off-{width}.png')

    # The question was closed, then the service failed, then it works. By keyboard.
    switch = page.locator('#noticeSwitch')
    page.evaluate("localStorage.setItem('stub.answer','\"default\"')")
    switch.focus()
    page.keyboard.press('Enter')
    note(page, 'Tap again to decide')
    state(page, 'Off on this device')
    page.evaluate("localStorage.removeItem('stub.answer');localStorage.setItem('stub.fail','1')")
    page.keyboard.press('Enter')
    note(page, 'could not set up notices')
    page.evaluate("localStorage.removeItem('stub.fail')")
    page.keyboard.press('Space')
    state(page, 'On for this device')
    assert page.evaluate("document.activeElement.id") == 'noticeSwitch', 'focus stays'
    assert switch.inner_text() == 'Turn off notices'
    page.click('#noticeTest')
    note(page, 'Test sent')
    log = server.job('log')
    assert log[-1]['title'] == 'Test notice from Sweep', log
    page.locator('#noticeNames').check()
    until(page, "JSON.parse(localStorage.getItem('sweep.notices')).names===true")
    layout(page, width)
    page.locator('#notices').scroll_into_view_if_needed()
    page.screenshot(path=f'{SHOTS}/notices-{width}.png')

    # Accessible names and states.
    tree = page.locator('#notices').aria_snapshot()
    for part in ['heading "Notices"', 'button "Turn off notices"', 'button "Send a test notice"', 'checkbox "Show room names in notices" [checked]']:
        assert part in tree, (part, tree)
    assert page.locator('#noticeState[role=status]').count() == 1

    # A reload keeps it on, with one worker from this site, and stores no page or answer.
    page.reload()
    page.wait_for_selector('#tabs', state='visible')
    checks(page)
    state(page, 'On for this device')
    assert page.is_checked('#noticeNames')
    assert page.evaluate('navigator.serviceWorker.getRegistrations().then(r=>r.map(x=>x.active.scriptURL))') == [server.url + '/notice-worker.js']
    assert page.evaluate('caches.keys()') == []
    return page


def worker(page, server):
    """The real worker gets what the server sent, while the page is closed."""
    context = page.context
    start = len(server.job('log'))
    page.goto('about:blank')
    sent = server.run()[start:]
    mine = [n for n in sent if n['title'] == 'Cleaning ended']
    assert len(mine) == 1, sent
    page.goto(server.url + '/')
    cdp = context.new_cdp_session(page)
    found = []
    cdp.on('ServiceWorker.workerRegistrationUpdated', lambda e: found.extend(e['registrations']))
    cdp.send('ServiceWorker.enable')
    for _ in range(40):
        if found:
            break
        page.wait_for_timeout(50)
    data = {k: mine[0][k] for k in ['title', 'body', 'tag']}
    for _ in range(2):  # Twice, as a service may do. One notice stays.
        cdp.send('ServiceWorker.deliverPushMessage', dict(origin=server.url + '/', registrationId=found[-1]['registrationId'], data=json.dumps(data)))
        page.wait_for_timeout(400)
    shown = page.evaluate("navigator.serviceWorker.getRegistration('/').then(r=>r.getNotifications()).then(l=>l.map(n=>({title:n.title,body:n.body,tag:n.tag})))")
    assert shown == [data], shown
    checks(page)


def off_and_out(page, server):
    page.wait_for_selector('#tabs', state='visible')
    checks(page)
    state(page, 'On for this device')
    page.click('#noticeSwitch')
    state(page, 'Off on this device')
    note(page, 'off on this device')
    assert page.evaluate("[localStorage.getItem('stub.sub'),localStorage.getItem('sweep.notices')]") == ['null', None]
    before = len(server.job('log'))
    assert len(server.run()) == before
    # On again, then sign out. This browser's address ends first, then the server forgets it.
    page.click('#noticeSwitch')
    state(page, 'On for this device')
    page.click('#signout')
    page.wait_for_selector('#signin', state='visible')
    assert page.evaluate("[localStorage.getItem('stub.sub'),localStorage.getItem('sweep.notices')]") == ['null', None]
    assert not page.errors, page.errors


def blocked(browser, server, subs):
    page = open_page(browser, server, 390, subs)
    page.add_init_script("if(!localStorage.getItem('stub.answer'))localStorage.setItem('stub.answer','\"denied\"')")
    sign_in(page, server)
    state(page, 'Off on this device')
    page.click('#noticeSwitch')
    until(page, "document.querySelector('#noticeState').textContent.startsWith('Blocked in this browser')")
    assert not page.is_visible('#noticeSwitch')
    assert 'subscribe' not in page.evaluate('calls')
    layout(page, 390)
    page.screenshot(path=f'{SHOTS}/notices-blocked-390.png')
    assert not page.errors, page.errors


def unsupported(browser, server):
    gone = "delete window.PushManager;"
    for agent, extra, words in [(IPHONE, '', 'Add to Home Screen'), (IPHONE, "Object.defineProperty(navigator,'standalone',{value:true});", 'need iOS 16.4'),
                                (None, '', 'does not support notices'), (None, "window.webkit={messageHandlers:{sweepFrame:{postMessage(){}}}};", 'Not available in the Sweep app')]:
        page = open_page(browser, server, 320, None, **(dict(user_agent=agent) if agent else {}))
        page.add_init_script(gone + extra)
        sign_in(page, server)
        until(page, "t=>document.querySelector('#noticeState').textContent.includes(t)", arg=words)
        assert not page.is_visible('#noticeSwitch') and not page.is_visible('#noticeLimits')
        layout(page, 320)
        if words == 'Add to Home Screen':
            page.screenshot(path=f'{SHOTS}/notices-iphone-320.png')
        assert not page.errors, page.errors
        page.context.close()


def other_account(browser, server, subs):
    """A subscription left by somebody else in this browser must not stay."""
    page = open_page(browser, server, 390, subs)
    sign_in(page, server)
    page.click('#noticeSwitch')
    state(page, 'On for this device')
    page.evaluate("localStorage.setItem('sweep.notices',JSON.stringify({account:'other',at:1}))")
    page.evaluate("localStorage.setItem('stub.sub',JSON.stringify({...JSON.parse(localStorage.getItem('stub.sub')),endpoint:'https://fcm.googleapis.com/fcm/send/old'}))")
    page.reload()
    page.wait_for_selector('#tabs', state='visible')
    checks(page)
    state(page, 'Off on this device')
    assert page.evaluate("localStorage.getItem('stub.sub')") == 'null'
    # Deleting everything ends it too, and says so before.
    page.click('#noticeSwitch')
    state(page, 'On for this device')
    page.locator('#eraseData summary').click()
    assert 'turns off notices on every device' in page.inner_text('#eraseData')
    page.check('#eraseConfirm')
    page.click('#eraseNow')
    page.wait_for_selector('#erasedNote', state='visible')
    assert page.evaluate("[localStorage.getItem('stub.sub'),localStorage.getItem('sweep.notices')]") == ['null', None]
    before = len(server.job('log'))
    server.run()
    assert len(server.job('log')) == before
    assert not page.errors, page.errors


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    localized = Server()
    page = open_page(browser, localized, 320, localized.info['subs'])
    sign_in(page, localized)
    state(page, 'Off on this device')
    table = json.loads(Path('ios/Sweep.swiftpm/SweepText.json').read_text(encoding='utf8'))
    for i, code in enumerate(['fr','es','de','hi','gu']):
        page.select_option('#language', code)
        state(page, table['Off on this device'][i])
        assert page.inner_text('#noticeSwitch') == table['Turn on notices'][i]
        layout(page, 320)
    page.click('#noticeSwitch')
    state(page, table['On for this device'][4])
    page.click('#noticeTest')
    note(page, table['Test sent. It should appear within a minute.'][4])
    assert localized.job('log')[-1]['title'] == table['Test notice from Sweep'][4]
    assert not page.errors, page.errors
    page.context.close()
    localized.proc.kill()
    for width in [320, 390, 820, 1366]:
        server = Server()
        subs = server.info['subs']
        page = full(browser, server, width, subs[:4])
        worker(page, server)
        off_and_out(page, server)
        assert all(u.startswith((server.url, 'about:', 'data:', 'blob:')) for u in page.requests), page.requests
        page.context.close()
        if width == 390:
            blocked(browser, server, subs[4:6])
            other_account(browser, server, subs[6:10])
        server.proc.kill()
    server = Server()
    unsupported(browser, server)
    server.proc.kill()
    # Switched off: no trace in the page.
    server = Server('off')
    page = open_page(browser, server, 390, None)
    sign_in(page, server)
    assert page.locator('#notices,link[rel=manifest]').count() == 0 and 'otices' not in page.inner_text('#checksView')
    assert not page.errors, page.errors
    server.proc.kill()
    browser.close()
print('Notice browser checks passed')
