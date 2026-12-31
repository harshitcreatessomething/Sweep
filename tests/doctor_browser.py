"""Connection doctor in a real browser, with a stubbed server. No live requests."""
import os
import subprocess
from playwright.sync_api import sync_playwright

HTML = subprocess.check_output(['node', '-p', "require('./web-page.cjs').page()"]).decode()
CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; worker-src blob:; img-src data:"
ORIGIN = 'https://test.invalid'
SHOTS = os.getenv('SHOTS', '/tmp')
room = dict(room='3', closed=True, name='Bedroom', points=[[0, 0], [4000, 0], [4000, 4000], [0, 4000], [0, 0]])
floor = dict(revision=1, rooms=[room], walls=[], at=132, edits={})


def frame(**extra):
    base = dict(state=dict(clean='idle', battery=65, dock='charging'), at=123, statusAgeMs=4000, floor=floor, location=None,
                receiver='Receiving outlines', remoteEnabled=True, ticket='t', coverage=dict(revision=1, rooms=[]))
    base.update(extra)
    return base


def check(browser, width):
    context = browser.new_context(viewport=dict(width=width, height=760), service_workers='block')
    context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=ORIGIN)
    t = context.new_page()
    t.clock.install()
    t.set_default_timeout(6000)
    errors, mode = [], dict(session='ready', read='ok')
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.on('console', lambda m: 'Content Security' in m.text and errors.append(m.text))

    def stub(route):
        url = route.request.url
        if url == ORIGIN + '/':
            return route.fulfill(content_type='text/html', body=HTML, headers={'Content-Security-Policy': CSP})
        assert url == ORIGIN + '/floor', url
        op = route.request.post_data_json['op']
        if op == 'session':
            if mode['session'] == 'waking':
                return route.fulfill(status=503, content_type='text/html', body='waking')
            if mode['session'] == 'expired':
                return route.fulfill(json=dict(login=True, expired=True))
            return route.fulfill(json=dict(selected=True, binding='b', cacheId='fake'))
        if op == 'control':
            return route.fulfill(status=400, json=dict(error='No confirmation. Check the Cube before trying again.'))
        assert op == 'read', op
        kind = mode['read']
        if kind == 'lost':
            return route.abort()
        if kind == 'rate':
            return route.fulfill(status=429, json={})
        if kind == 'silent':
            return route.fulfill(json=frame(state=None))
        if kind == 'stale':
            return route.fulfill(json=frame(statusAgeMs=400000))
        return route.fulfill(json=frame())
    context.route('**/*', stub)

    def wait(seconds):
        # One second at a time, so replies can arrive between the page's timers.
        for _ in range(seconds):
            t.clock.run_for(1000)
            t.wait_for_timeout(25)

    def title():
        return t.locator('.doctorHome h3').inner_text() if t.locator('.doctorHome').is_visible() else None

    def links():
        return t.eval_on_selector_all('.doctorHome li b', 'els=>els.map(e=>e.textContent)')

    def layout(name, shot=True):
        assert t.evaluate('document.documentElement.scrollWidth<=innerWidth'), (name, width, 'overflow')
        card = t.locator('.doctorHome')
        sizes = t.eval_on_selector_all('.doctorHome p', 'els=>els.filter(e=>e.textContent).map(e=>parseFloat(getComputedStyle(e).fontSize))')
        assert min(sizes) >= 14, (name, width, sizes)
        assert t.locator('.doctorHome .doctorCopy').bounding_box()['height'] >= 44
        stop = t.locator('#deck [data-cmd=Stop]')
        if stop.is_visible():
            a, b = stop.bounding_box(), card.bounding_box()
            assert a['y'] + a['height'] <= b['y'], (name, width, 'card above Stop', a, b)
            stop.scroll_into_view_if_needed()
            box = stop.bounding_box()
            hit = t.evaluate("([x,y])=>document.elementFromPoint(x,y)?.closest('[data-cmd]')?.dataset.cmd",
                             [box['x'] + box['width'] / 2, box['y'] + box['height'] / 2])
            assert hit == 'Stop' and box['height'] >= 44, (name, width, hit)
        if shot:
            card.scroll_into_view_if_needed()
            t.screenshot(path=f'{SHOTS}/doctor-{name}-{width}.png')

    t.goto(ORIGIN + '/')
    t.wait_for_selector('#deck', state='visible')
    wait(8)
    assert title() is None, title()
    live = t.locator('.doctorLive')
    assert live.inner_text() == ''
    stop_before = t.locator('#deck [data-cmd=Stop]').bounding_box()['y']
    # Count every announcement.
    t.evaluate("window.said=[];new MutationObserver(()=>said.push(document.querySelector('.doctorLive').textContent)).observe(document.querySelector('.doctorLive'),{childList:true})")

    mode['read'] = 'silent'
    wait(5)
    assert title() is None, 'a short problem stays quiet'
    wait(8)
    assert title() == 'No status from your Cube', title()
    assert links() == ['Working', 'Working', 'Not known', 'Not known'], links()
    assert t.locator('#deck [data-cmd=Stop]').bounding_box()['y'] == stop_before
    layout('silent')
    wait(20)
    said = t.evaluate('said')
    assert len(said) == 1 and said[0].startswith('No status from your Cube'), said

    # Keyboard copy.
    t.locator('.doctorHome .doctorCopy').focus()
    t.keyboard.press('Enter')
    wait(1)
    report = t.evaluate('navigator.clipboard.readText()')
    assert report.startswith('Sweep connection report') and 'Cube: Not known' in report, report
    for private in ['Bedroom', 'fake', 'Receiving outlines\nb', ORIGIN, '@']:
        assert private not in report, private
    assert t.locator('.doctorHome .doctorSaid').inner_text() == 'Report copied.'
    t.evaluate('document.activeElement.blur()')

    mode['read'] = 'ok'
    wait(7)
    assert title() is None, title()
    assert t.evaluate('said').pop() == 'Connection is back.'

    for kind, expected in [('stale', 'Cube status is old'), ('lost', 'Can’t reach Sweep'), ('rate', 'Too many requests')]:
        mode['read'] = kind
        wait(14)
        assert title() == expected, (kind, title())
        layout(kind)
        mode['read'] = 'ok'
        if kind == 'rate':
            wait(600)
        wait(8)
        assert title() is None, (kind, title())

    context.set_offline(True)
    wait(8)
    assert title() == 'This phone is offline', title()
    assert links()[0] == 'Broken'
    layout('offline')
    context.set_offline(False)
    wait(8)
    assert title() is None, title()

    # A command that the Cube does not confirm.
    t.click('#go')
    wait(2)
    assert title() == 'Your last command wasn’t confirmed', title()
    layout('command')
    wait(125)
    assert title() is None, title()

    # Always in Checks, and never twice.
    t.click('#tabs button:has-text("Checks")')
    assert t.locator('.doctorChecks h3').inner_text() == 'Connection looks fine'
    assert not t.locator('.doctorHome').is_visible()
    t.locator('.doctorChecks').scroll_into_view_if_needed()
    t.screenshot(path=f'{SHOTS}/doctor-checks-{width}.png')
    mode['read'] = 'silent'
    wait(14)
    assert t.locator('.doctorChecks h3').inner_text() == 'No status from your Cube'
    assert not t.locator('.doctorHome').is_visible()

    # Steering: the card goes below Brake, so no stop control moves.
    t.click('#tabs button:has-text("Drive")')
    wait(8)
    brake = t.locator('[data-cmd=Brake]').bounding_box()
    assert brake['y'] + brake['height'] <= t.locator('.doctorHome').bounding_box()['y'], (width, 'card above Brake')
    layout('drive', False)

    # Sign-in screen: waking, then an ended sign-in.
    mode['session'], mode['read'] = 'waking', 'ok'
    t.reload()
    wait(14)
    assert title() == 'Sweep is waking up', title()
    layout('waking')
    mode['session'] = 'expired'
    t.reload()
    wait(2)
    assert title() == 'Sign in again', title()
    assert t.is_visible('#signin')
    layout('expired')
    assert not errors, errors
    context.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for size in [320, 390, 820, 1366]:
            check(browser, size)
            print('Passed', size, flush=True)
        browser.close()
