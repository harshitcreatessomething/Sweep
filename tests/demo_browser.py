"""Account-free Sweep. Serve only the real sign-in HTML and one signed-out response."""
import json
import os
from pathlib import Path

from browser_checks import HTML, sync_playwright, until
import subprocess

DEMO = subprocess.check_output(['node', '-p', "require('./web-page.cjs').demo()"]).decode()

SITE = 'https://test.invalid/'
POLICY = Path('hosted.cjs').read_text(encoding='utf8').split("setHeader('Content-Security-Policy',\"")[1].split('"')[0]
TEXT = json.loads(Path('ios/Sweep.swiftpm/SweepText.json').read_text(encoding='utf8'))
CODES = ['en', 'fr', 'es', 'de', 'hi', 'gu']

# Simulate the iOS host in every frame, including a frame with an opaque origin.
# Also catch attempts that CSP blocks before a request reaches the network.
GUARDS = """(() => {
  const warn = detail => console.error('Demo boundary: ' + detail)
  addEventListener('securitypolicyviolation', e => warn(e.violatedDirective))
  const bridge = name => ({postMessage() {
    if (window !== top || document.querySelector('#demoDialog[open]')) warn(name)
  }})
  window.webkit = {messageHandlers: {
    sweepFrame: bridge('native frame'),
    sweepLanguage: bridge('native language')
  }}
  if (window === top) {
    localStorage.setItem('sweep.map.v1.other', 'synthetic floor')
    sessionStorage.setItem('sweepMap','synthetic pairing')
    document.cookie = 'fixture=unchanged; SameSite=Strict; Secure'
  }
})()"""
STORAGE = '() => [document.cookie, {...localStorage}, {...sessionStorage}]'


def banner(frame):
    # A Playwright click would scroll the exit into view even if it had disappeared.
    assert 'Demo' in frame.inner_text('#demoBar')
    assert frame.eval_on_selector('#exitDemo', """el => {
        const r = el.getBoundingClientRect()
        return !el.disabled && r.top >= 0 && r.bottom <= innerHeight &&
          r.width >= 44 && r.height >= 44 && el.contains(document.elementFromPoint(
            r.x+r.width/2, r.y+r.height/2)) && document.documentElement.scrollWidth <= innerWidth
    }""")


def picture(frame, selector):
    # Capture the text of the specific canvas encoded for download. Never write a file.
    frame.evaluate("""() => {
        const proto = CanvasRenderingContext2D.prototype, saved = new WeakMap()
        const paint = proto.fillText, encode = HTMLCanvasElement.prototype.toBlob
        const click = HTMLAnchorElement.prototype.click
        window.picture = null
        proto.fillText = function(text,...args) {
          saved.set(this.canvas, (saved.get(this.canvas) || '') + text)
          return paint.call(this,text,...args)
        }
        HTMLCanvasElement.prototype.toBlob = function(done,...args) {
          const text = saved.get(this)
          HTMLCanvasElement.prototype.toBlob = encode
          proto.fillText = paint
          return encode.call(this, blob => {
            HTMLAnchorElement.prototype.click = function() {
              HTMLAnchorElement.prototype.click = click
              window.picture = {text, file:this.download, type:blob.type, size:blob.size}
            }
            done(blob)
          }, ...args)
        }
    }""")
    frame.click(selector)
    until(frame, '!!window.picture')
    image = frame.evaluate('window.picture')
    assert image['type'] == 'image/png' and image['size'] > 1000, image
    assert 'Demo' in image['text'] and 'demo' in image['file'].lower(), image
    return image['text']


def replay_report(frame, column):
    frame.locator('#tabs button').nth(3).click()
    frame.click('#cleaningHistory summary')
    # The second demo run covers all four rooms.
    frame.locator('.replayRun').nth(1).click()
    frame.wait_for_selector('#replayCanvas')
    report = picture(frame, '#replaySave')
    run = frame.evaluate('runLog[1]')
    date = frame.evaluate("""() => new Date(runLog[1].at).toLocaleString(
        document.documentElement.lang, {dateStyle:'full',timeStyle:'short'})""")
    assert date in report, report
    assert frame.locator('#runHistory time').nth(1).inner_text() in frame.inner_text('#replayAbout')
    for key, value in [
        ('Sweep / Cleaning report', None),
        ('{0} min reported', run['seconds'] // 60),
        ('{0} m² reported', run['area']),
        ('Reported position', None),
        ('Not seen in this run (estimate)', None),
        ('% not seen', None),
        ('Positions are samples and do not prove cleaning. Floor not seen can be furniture or missing readings.', None),
    ]:
        assert TEXT[key][column].format(value) in report, report
    assert 'Kitchen' not in report and TEXT['Kitchen'][column] not in report, report


def exercise(frame):
    assert frame.locator('#plan polygon[data-room]').count() >= 2
    assert frame.is_visible('#mapZones') and frame.locator('#zoneLayer .noGoArea').count()
    assert frame.evaluate('Object.values(floor.edits).some(e=>e.names?.length>1)')
    frame.click('#solidToggle')
    frame.wait_for_selector('#solidView')
    until(frame, 'sweepSolid.read().shown && !sweepSolid.read().moving')
    banner(frame)
    assert frame.evaluate('sweepSolid.read().zones > 0')
    assert frame.get_attribute('#solidView', 'aria-describedby') == 'demoBar'
    assert 'Demo' in frame.evaluate("getComputedStyle(document.getElementById('canvas'),'::after').content")
    frame.click('#solidToggle')
    frame.click('#planDue')
    frame.select_option('#baseRoom', '0')
    frame.click('#compare')
    frame.wait_for_selector('#routine')
    assert frame.evaluate("shownRoute.ids.length===2 && remoteState.clean==='idle'")
    frame.locator('#tabs button').first.click()
    frame.select_option('#areaPick', '0:1')
    frame.click('#areaUse')
    frame.wait_for_selector('#zoneReview')
    assert frame.is_disabled('#zoneNow') and 'Dining' in frame.inner_text('#areaCover')
    frame.click('#zoneCancel')
    frame.click('#go[data-cmd=Start]')
    frame.wait_for_selector('#go[data-cmd=Pause]')
    start = frame.evaluate('[fix.x,fix.y]')
    until(frame, f'fix.x !== {start[0]} || fix.y !== {start[1]}')
    frame.click('#go[data-cmd=Pause]')
    frame.wait_for_selector('#go[data-cmd=Resume]')
    held = frame.evaluate('[fix.x,fix.y]')
    frame.evaluate('sync()')
    assert frame.evaluate('[fix.x,fix.y]') == held
    frame.click('#go[data-cmd=Resume]')
    frame.wait_for_selector('#go[data-cmd=Pause]')
    until(frame, f'fix.x !== {held[0]} || fix.y !== {held[1]}')
    frame.click('#deck [data-cmd=Stop]')
    until(frame, "remoteState.clean === 'idle'")
    frame.click('#deck [data-cmd=Dock]')
    until(frame, "remoteState.dock === 'charging'")
    frame.click('#demoFault')
    until(frame, "remoteState.clean === 'error' && remoteState.faults.length > 0")
    assert 'Main brush' in frame.inner_text('#demoCaption')
    frame.click('#demoFault')
    until(frame, "remoteState.clean !== 'error'")

    frame.locator('#tabs button', has_text='Checks').click()
    assert not frame.locator('#household:visible,#eraseData:visible,#pickMapFile:visible,#saveMapFile:visible').count()
    frame.click('#offlineCopy summary')
    picture(frame, '#exportFloor')
    frame.click('#cleaningHistory summary')
    assert frame.locator('#runHistory li').count() > 0
    frame.locator('.replayRun').first.click()
    frame.wait_for_selector('#replayCanvas')
    banner(frame)
    picture(frame, '#replaySave')
    frame.click('#replayPlay')
    until(frame, "document.getElementById('replaySeek').value < +document.getElementById('replaySeek').max")
    banner(frame)


def check(page, width):
    errors, requests = [], []
    page.set_default_timeout(9000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.text.startswith('Demo boundary:') else None)
    page.on('websocket', lambda ws: errors.append('WebSocket'))
    page.on('popup', lambda other: errors.append('Popup'))

    def serve(route):
        req = route.request
        requests.append(req.url)
        if len(requests) == 1 and req.url == SITE:
            return route.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': POLICY})
        if len(requests) == 2 and req.url == SITE+'floor' and req.post_data_json['op'] == 'session':
            return route.fulfill(json=dict(login=True))
        # The sample home is one plain download, the first time somebody opens it.
        if len(requests) == 3 and req.url == SITE+'demo' and req.method == 'GET':
            return route.fulfill(content_type='text/plain', body=DEMO)
        return route.abort()

    page.context.route('**/*', serve)
    page.add_init_script(GUARDS)
    page.goto(SITE)
    page.wait_for_selector('#tryDemo')
    assert requests == [SITE, SITE+'floor'], requests
    for i, code in enumerate(CODES):
        page.select_option('#language', code)
        snapshot = page.evaluate(STORAGE)
        page.click('#tryDemo')
        iframe = page.wait_for_selector('#demoFrame')
        assert 'allow-same-origin' not in iframe.get_attribute('sandbox').split()
        frame = iframe.content_frame()
        frame.wait_for_selector('#go')
        assert frame.evaluate('document.documentElement.lang') == code
        assert frame.inner_text('#go').strip() == ('Clean all' if not i else TEXT['Clean all'][i-1])
        assert frame.is_visible('#today')
        assert frame.inner_text('#exitDemo').strip() == ('Exit demo' if not i else TEXT['Exit demo'][i-1])
        assert frame.evaluate("""() => {
            try {return !parent.document} catch(e) {return e.name === 'SecurityError'}
        }""")
        assert not frame.locator('#tryDemo:visible,#signin:visible,#signout:visible,#back:visible').count()
        banner(frame)
        if not i:
            # A background session check on the outer page must be blocked too.
            assert page.evaluate("""async () => {
              try { await api({op:'session'}); return false } catch { return true }
            }""")
            # An unknown operation must fail locally, never fall back to a real API.
            assert frame.evaluate("""async () => {
              for (const op of ['login','verify','select','restoreMap','erase','logout']) {
                try { await api({op}); return false } catch {}
              }
              return true
            }""")
            exercise(frame)
        else:
            replay_report(frame, i-1)
            # The picker in the simulation must neither persist the change nor notify iOS.
            frame.select_option('#language', 'en')
            assert frame.locator('#runHistory time').nth(1).inner_text() in frame.inner_text('#replayAbout')
            assert frame.inner_text('#exitDemo').strip() == 'Exit demo'
            assert page.input_value('#language') == code
        frame.click('#exitDemo')
        page.wait_for_selector('#demoFrame', state='detached')
        page.wait_for_selector('#tryDemo')
        assert page.is_visible('#signin') and page.is_hidden('main')
        assert page.evaluate(STORAGE) == snapshot
        assert not errors, (width,code,errors)
        assert requests == [SITE, SITE+'floor', SITE+'demo'], requests
    print('Offline demo, all six languages passed', width, flush=True)


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in (320, 1366):
            # Playwright's service_workers='block' injects a script which reads
            # navigator.serviceWorker even on a sandboxed, opaque origin.
            page = browser.new_page(viewport=dict(width=width, height=844), has_touch=True)
            try:
                check(page, width)
            finally:
                page.close()
        browser.close()
