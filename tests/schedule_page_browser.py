"""Cube schedules in the full Clean tab. Every HTTP request is intercepted."""
import os
from playwright.sync_api import sync_playwright
from browser_checks import until
from cube_browser import PAGE
from demo_browser import CODES, DEMO, GUARDS, POLICY, SITE

SUMMARY = '#cleanPane #schedulePart > details#cubeSchedules > summary'
BODY = '#scheduleBody'
SID, ONCE = '18000000000001', '18000000000002'
ITEM = dict(sid=SID, time='08:15', days=[0, 6], rooms=['1'], enabled=True, editable=True)
SINGLE = dict(sid=ONCE, time='14:30', days=[], rooms=None, enabled=False, once=True, editable=False)
LIST = dict(op='cubeSchedule', do='list', binding='test')
WARNING = 'The Cube starts by itself at that time, even when nobody is at home.'


def until(page, condition):
    """Playwright's own polling needs eval, which the page forbids. Poll from here."""
    for _ in range(200):
        if page.evaluate(condition):
            return
        page.wait_for_timeout(50)
    raise AssertionError('Timed out: ' + condition)


def fixture(t, role='owner', enabled=True):
    t.set_default_timeout(5000)
    calls, errors, held = [], [], []
    room = dict(room='1', closed=True, points=[[0, 0], [4000, 0], [4000, 3000], [0, 3000], [0, 0]])
    rooms = [dict(id='0', name='Hall'), dict(id='1', name='Studio')]
    frame = dict(role=role, cubeEnabled=enabled, canStop=True, at=100, build='aaaaaaaaaaaa',
                 state=dict(clean='idle', dock='charging', battery=90),
                 coverage=dict(revision=1, floorVersion=1, graph=2, rooms=rooms),
                 floor=dict(revision=1, rooms=[room], walls=[], at=100,
                            edits={'1': dict(axis='x', percent=50, names=['Stop', 'Library'])}))
    if role != 'viewer':
        frame.update(remoteEnabled=True, ticket='fake')
    session = dict(binding='test', role=role, cacheId='fake', selected=True)
    report = dict(version='v1', items=[ITEM, SINGLE], rooms=rooms, canAdd=True, unsupported=0)
    reply = {}

    def stub(r):
        if r.request.url == SITE:
            return r.fulfill(content_type='text/html', body=PAGE, headers={'Content-Security-Policy': POLICY})
        if r.request.url != SITE+'floor':
            return r.abort()
        q = r.request.post_data_json
        if q['op'] in ('session', 'read'):
            return r.fulfill(json=session if q['op'] == 'session' else frame)
        if q['op'] == 'route':
            assert q['base'] == '0' and q['ids'] == ['1']
            return r.fulfill(json=dict(plan='fake', ids=['1'], before=2, after=2, legs=[]))
        calls.append(q)
        if q['op'] == 'cubeSchedule':
            if reply.get('hold'):
                held.append(r)
                return
            return r.fulfill(status=reply.get('status', 200), json=reply.get('body', report))
        return r.fulfill(status=403, json={})

    t.on('pageerror', lambda e: errors.append(str(e)))
    t.add_init_script("""window.published=[]; window.webkit={messageHandlers:{
      sweepFrame:{postMessage:v=>published.push(v)},sweepLanguage:{postMessage:()=>{}}
    }}""")
    t.route('**/*', stub)
    t.goto(SITE)
    until(t, '!!floor&&!reading')
    if role != 'viewer':
        t.locator('#tabs button', has_text='Clean').click()
    assert not calls and not errors, (calls, errors)
    return frame, report, reply, calls, held, errors


def fits(t):
    bad = t.eval_on_selector_all('#schedulePart *:not(.csHidden)', """all=>all.filter(e=>e.offsetParent &&
      (e.clientWidth && e.scrollWidth>e.clientWidth+2 ||
      e.matches('button,input') && e.getBoundingClientRect().height<43.5)).map(e=>e.outerHTML.slice(0,120))""")
    assert not bad and t.evaluate('document.documentElement.scrollWidth<=innerWidth'), bad


def check(t):
    frame, report, reply, calls, held, errors = fixture(t)
    assert t.inner_text(SUMMARY).strip() == 'Schedules on your Cube'
    t.click(SUMMARY)
    action = lambda name: t.locator(f'{BODY} button[data-action="{name}"]')
    toggle = t.locator(f'{BODY} button.flip[role=switch][data-action=toggle]')
    toggle.wait_for()
    assert calls == [LIST] and toggle.get_attribute('aria-checked') == 'true'
    single = t.locator(f'{BODY} [data-sid="{ONCE}"]')
    assert 'One time' in single.inner_text() and not single.locator('button').count()
    assert 'Stop / Library' in t.inner_text(BODY) and 'Studio' not in t.inner_text(BODY)
    assert 'starts by itself' in t.inner_text(BODY)
    titles, warnings = set(), set()
    for code in CODES:
        t.select_option('#language', code)
        t.evaluate('()=>new Promise(requestAnimationFrame)')
        titles.add(t.inner_text(SUMMARY))
        warnings.add(t.locator(BODY + ' .csWarn').first.inner_text())
        assert 'Stop / Library' in t.inner_text(BODY)
        fits(t)
    assert len(titles) == len(warnings) == 6, (titles, warnings)
    t.select_option('#language', 'en')
    # The weekly calendar shortcut only appears after comparing a route.
    assert t.is_hidden('#scheduleReminder')
    t.locator('#tabs button', has_text='Route').click()
    t.select_option('#baseRoom', '0')
    t.locator('#targets button').nth(1).click()
    t.click('#compare')
    t.wait_for_selector('#routine')
    t.locator('#tabs button', has_text='Clean').click()
    t.click('#scheduleReminder')
    assert t.is_visible('#runWhen') and t.is_visible('#addReminder')
    assert t.evaluate("document.activeElement===document.querySelector('#addReminder').closest('details').querySelector('summary')")
    t.locator('#targets button').nth(1).click()
    t.locator('#tabs button', has_text='Clean').click()
    assert t.is_hidden('#scheduleReminder') and calls == [LIST]
    action('edit').click()
    assert 'Stop / Library' in t.inner_text(BODY + ' [data-room="1"]')
    t.fill(BODY + ' input[type=time]', '09:31')
    action('review').click()
    assert WARNING in t.inner_text(BODY) and 'Stop / Library' in t.inner_text(BODY)
    assert calls == [LIST]
    fits(t)
    # Another phone changed this entry. The new report replaces the review.
    report.update(version='v2', items=[dict(ITEM, time='07:23'), SINGLE])
    reply.update(body=dict(report, outcome='stale'))
    action('confirm').click()
    toggle.wait_for()
    assert '07:23' in t.inner_text(BODY) and '09:31' not in t.inner_text(BODY)
    assert 'Nothing was sent' in t.inner_text(BODY + ' [role=alert]')
    assert calls == [LIST, dict(LIST, do='edit', sid=SID, confirm=True, version='v1',
                                time='09:31', days=[0, 6], rooms=['1'])], calls
    for code, text in ((400, 'This list is out of date. Read the schedules again.'),
                       (409, 'Another request is running. Nothing was sent.')):
        calls.clear()
        reply.update(status=code, body=dict(error=text))
        toggle.click()
        assert not calls and WARNING in t.inner_text(BODY)
        t.wait_for_selector(BODY + ' [data-action=confirm]:enabled')
        action('confirm').evaluate('b=>{b.click();b.click()}')
        action('refresh').wait_for()
        assert text in t.inner_text(BODY + ' [role=alert]'), t.inner_text(BODY)
        assert not toggle.is_visible() and not action('confirm').is_visible()
        reply.clear()
        action('refresh').click()
        toggle.wait_for()
        assert calls == [dict(LIST, do='toggle', sid=SID, version='v2', confirm=True, enabled=False), LIST], calls
    # A private rename does not change the getSched_V2 row on the Cube.
    calls.clear()
    action('edit').click()
    t.fill(BODY + ' input[type=time]', '12:15')
    action('review').click()
    frame['floor']['edits']['1']['names'] = ['Studio', 'Office']
    frame['floor']['revision'] += 1
    t.evaluate('sync()')
    until(t, "names('1') === 'Studio / Office'")
    action('confirm').click()
    action('refresh').wait_for()
    assert not calls and 'out of date' in t.inner_text(BODY + ' [role=alert]')
    action('refresh').click()
    toggle.wait_for()
    assert calls == [LIST] and 'Studio / Office' in t.inner_text(BODY)
    # Drop the feature during a pending read. No late reply can repopulate it.
    calls.clear()
    reply.update(hold=True)
    with t.expect_request(lambda r: r.url == SITE+'floor' and r.post_data_json['op'] == 'cubeSchedule'):
        action('refresh').click()
    frame['cubeEnabled'] = False
    t.evaluate('sync()')
    t.wait_for_selector('#schedulePart', state='hidden')
    assert len(held) == 1
    held.pop().fulfill(json=report)
    t.evaluate('()=>new Promise(requestAnimationFrame)')
    assert calls == [LIST] and '07:23' not in t.text_content(BODY)
    assert t.evaluate("published.length>0&&!JSON.stringify(published).includes('18000000000001')")
    assert not errors, errors


def demo(t):
    errors, seen = [], []

    def stub(r):
        seen.append(r.request.url)
        if r.request.url == SITE:
            return r.fulfill(content_type='text/html', body=PAGE, headers={'Content-Security-Policy': POLICY})
        if r.request.url == SITE+'floor' and r.request.post_data_json['op'] == 'session':
            return r.fulfill(json=dict(login=True))
        if r.request.url == SITE+'demo':
            return r.fulfill(content_type='text/plain', body=DEMO)
        return r.abort()

    t.on('pageerror', lambda e: errors.append(str(e)))
    t.on('console', lambda m: errors.append(m.text) if m.text.startswith('Demo boundary:') else None)
    t.add_init_script(GUARDS)
    t.route('**/*', stub)
    t.goto(SITE)
    t.click('#tryDemo')
    frame = t.wait_for_selector('#demoFrame').content_frame()
    frame.wait_for_selector('#go')
    # The sample Cube answers from memory. No request may follow the demo itself.
    frame.locator('#tabs button', has_text='Clean').click()
    frame.click(SUMMARY)
    frame.wait_for_selector('#scheduleBody time')
    assert frame.locator('#scheduleBody time').all_inner_texts() == ['09:30', '18:00']
    assert not errors and seen == [SITE, SITE+'floor', SITE+'demo'], (errors, seen)


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width, height, scheme in [(320, 640, 'dark'), (390, 844, 'light'), (1366, 900, 'light')]:
            page = browser.new_page(viewport=dict(width=width, height=height), color_scheme=scheme, service_workers='block')
            check(page)
            page.close()
            print('Clean tab schedules passed at', width, 'in six languages', flush=True)
        for role, enabled in [('owner', False), ('controller', True), ('viewer', True)]:
            page = browser.new_page(viewport=dict(width=390, height=844), service_workers='block')
            fixture(page, role, enabled)
            assert page.is_hidden('#schedulePart') and page.is_hidden(BODY)
            page.close()
        demo(browser.new_page(viewport=dict(width=390, height=844)))
        browser.close()
        print('Owner, feature switch and sandboxed demo passed')
