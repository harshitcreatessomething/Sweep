"""Offline layout checks for setup and interrupting a clean. Run from the repo root."""
import os
import sys

from browser_checks import HTML
from playwright.sync_api import sync_playwright


def check_page(page, width):
    frame = dict(state=dict(clean='idle', dock='charging', battery=80), at=123,
                 ticket='fake', remoteEnabled=True, floor=None, coverage=dict(revision=1, rooms=[]))
    errors, actions, failures = [], [], []

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML)
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'control':
            actions.append(q['action'])
            return route.fulfill(json=dict(ack=True, at=frame['at']))
        if q['op'] == 'diagnostics':
            rows = [dict(key=k, status='unavailable', values={}) for k in ('Battery', 'Faults')]
            return route.fulfill(json=dict(rows=rows, more=False, total=2))
        session = dict(selected=True, binding='mock', cacheId='test')
        return route.fulfill(json=dict(session=session, read=frame)[q['op']])

    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', stub)
    page.goto('https://test.invalid/')
    page.wait_for_selector('#go')
    stop = '#deck [data-cmd=Stop]'

    def tab(name):
        page.locator('#tabs button', has_text=name).click()

    def bottom():
        page.evaluate("window.scrollTo(0,1e5);document.querySelector('aside').scrollTop=1e5")

    def reachable(where, selector):
        # Locator clicks auto-scroll, hiding controls which are unreachable at this position.
        rect, hit = page.eval_on_selector(selector, """el=>{
          const r=el.getBoundingClientRect()
          return [r.toJSON(), !el.disabled && r.width>=44 && r.height>=44 &&
            r.top>=0 && r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
            el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))]
        }""")
        if not hit:
            failures.append((where, selector, rect))
        return hit

    if width <= 760:
        reachable('first screen', '#surveyButton')
        reachable('first screen', '#tabs button:last-child')
    page.click('#surveyButton')
    bottom()
    reachable('setup', '#begin')
    reachable('setup', stop)
    page.eval_on_selector('#tabs', "el => el.scrollIntoView({block:'start'})")
    reachable('return to tabs', '#tabs button')
    tab('Route')
    bottom()
    reachable('route', stop)
    frame['state']['dock'] = 'not charging'
    page.evaluate('sync()')
    tab('Drive')
    page.check('#nearby')
    bottom()
    reachable('steering', '#pad [data-cmd=Brake]')
    reachable('steering', '#pad [data-cmd=Forward]')
    if reachable('steering', stop):
        page.click(stop)
        page.wait_for_function('!busy')
        assert actions == ['StopAll']
    tab('Checks')
    page.click('#runChecks')
    page.wait_for_selector('#reports section')
    bottom()
    reachable('checks', '#eraseData summary')
    reachable('checks', stop)

    # A new coverage layer must reveal the stage even without room outlines.
    frame.update(at=125, state=dict(clean='cleaning', dock='not charging', battery=78),
                 coverage=dict(revision=2, rooms=[], survey=dict(area=1, loose=[[0, 0, 10]])))
    page.evaluate('sync()')
    assert page.locator('#travel').bounding_box()['height'] > 100
    room = dict(room='1', closed=True, points=[[0, 0], [4000, 0], [4000, 3000], [0, 3000], [0, 0]])
    frame.update(at=126, floor=dict(revision=1, rooms=[room], walls=[], edits={}, at=126),
                 coverage=dict(revision=3, floorVersion=1, rooms=[dict(id='1', name='Study')]))
    page.evaluate('sync()')
    tab('Rooms')
    page.click('#list .room')
    assert page.is_visible('#plan')
    reachable('open room editor', stop)
    reachable('open room editor', '#go')
    page.click('#x')
    bottom()
    reachable('room editor', '#save')
    reachable('room editor', stop)
    if reachable('room editor', '#go'):
        assert page.inner_text('#go').strip() == 'Pause'
        page.click('#go')
        page.wait_for_function('!busy')
        assert actions == ['StopAll', 'Pause']
        assert page.is_visible('#edit')
    # Nothing in the editor may start or move the Cube. Closing it gives the buttons back.
    for state, label in ((dict(clean='idle', dock='not charging'), 'Clean all'), (dict(clean='paused', dock='not charging'), 'Resume')):
        frame.update(at=frame['at']+30, state=dict(state, battery=78))
        page.evaluate('expect=null;sync()')
        page.wait_for_timeout(1600)
        assert page.inner_text('#go').strip() == label
        assert page.is_disabled('#go') and page.is_disabled('#deck [data-cmd=Dock]') and page.is_enabled(stop)
    page.click('#cancel')
    assert page.is_hidden('#edit') and page.is_enabled('#go') and page.is_enabled('#deck [data-cmd=Dock]')
    page.click('#list .room')
    assert page.is_disabled('#go') and page.is_enabled(stop)
    assert actions == ['StopAll', 'Pause']

    # A read-only session still needs the waiting message, without live controls.
    frame.update(remoteEnabled=False, ticket=None, floor=None, coverage=dict(revision=4, rooms=[]))
    page.reload()
    page.wait_for_selector('#waiting')
    assert not page.is_visible(stop)
    assert not errors, errors
    assert not failures, failures


def check_crowded(page, width):
    """Cleaning with the 3D view, rooms due and a lost Cube: no card may move or cover Stop."""
    now = page.evaluate('Date.now()')
    square = [[0, 0], [4000, 0], [4000, 3000], [0, 3000], [0, 0]]
    frame = dict(state=dict(clean='cleaning', dock='not charging', battery=70), at=123, ticket='fake', remoteEnabled=True,
                 zoneEnabled=True, floor=dict(revision=1, walls=[], edits={}, at=99, rooms=[dict(room='1', closed=True, points=square)]),
                 history=[dict(at=now-86400000*d, seconds=1800, area=30, rooms=['1']) for d in (10, 12, 14)],
                 coverage=dict(graph=1, revision=1, floorVersion=1, rooms=[dict(id='1', name='Study')]))
    actions, errors = [], []

    def stub(route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=HTML)
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        q = route.request.post_data_json
        if q['op'] == 'control':
            actions.append(q['action'])
            return route.fulfill(json=dict(ack=True, at=124))
        return route.fulfill(json=dict(session=dict(selected=True, binding='mock', cacheId='test'), read=frame)[q['op']])

    where = """()=>{const el=document.querySelector('#deck [data-cmd=Stop]'),r=el.getBoundingClientRect()
      return [r.top,r.top>=0&&r.bottom<=innerHeight&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))]}"""
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script("try{localStorage.setItem('sweep.view3d','1')}catch{}")
    page.route('**/*', stub)
    page.goto('https://test.invalid/')
    page.wait_for_function('sweepSolid.read().shown&&!sweepSolid.read().moving')
    assert 'Study is due' in page.inner_text('#todayText')
    top, seen = page.evaluate(where)
    assert seen, top
    frame['state'] = None
    page.evaluate('sync()')
    page.wait_for_selector('.doctorHome', timeout=12000)
    assert page.evaluate(where) == [top, True], 'the doctor card moved Stop'
    page.locator('#list .room').first.evaluate('el => el.click()')
    assert page.is_visible('#edit') and page.is_hidden('.doctorHome') and page.evaluate(where)[1]
    page.click('#x')
    for selector in ('#today', '.doctorHome', '#mapBackups'):
        page.evaluate("s => document.querySelector(s).scrollIntoView({block:'start'})", selector)
        assert page.evaluate(where)[1], selector
    page.click('#deck [data-cmd=Stop]')
    page.wait_for_function('!busy')
    assert actions == ['Stop'] and not errors, (actions, errors)


if __name__ == '__main__':
    with sync_playwright() as playwright:
        if sys.argv[1:] == ['--webkit']:
            browser = playwright.webkit.launch()
        else:
            browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width, height in [(320, 568), (390, 844), (820, 568)]:
            page = browser.new_page(viewport=dict(width=width, height=height),
                                    has_touch=True, service_workers='block')
            page.set_default_timeout(5000)
            check_page(page, width)
            print('First-use controls passed', width, height, flush=True)
            page.close()
            page = browser.new_page(viewport=dict(width=width, height=height if width <= 760 else 844),
                                    has_touch=True, service_workers='block')
            page.set_default_timeout(5000)
            check_crowded(page, width)
            print('Stop stays put with every card', width, height, flush=True)
            page.close()
        browser.close()
