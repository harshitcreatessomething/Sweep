"""Offline Stop reachability in the integrated Sweep page. Run from repository root."""
import os
import sys
from playwright.sync_api import sync_playwright
from browser_checks import until
from cube_browser import START
from schedule_page_browser import fixture, SITE, SUMMARY, until
from stop_browser import tab

# Visibility in Playwright includes elements several screens away. A real tap
# cannot scroll there. Check the actual hit target, then use touch coordinates.
HIT = """() => {
  for (const b of document.querySelectorAll('button[data-cmd=Stop]:enabled')) {
    const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2
    if(r.width>=44 && r.height>=44 && r.left>=0 && r.right<=innerWidth &&
       r.top>=0 && r.bottom<=innerHeight && b.contains(document.elementFromPoint(x,y)))
      return [x,y]
  }
  return null
}"""


def check(browser, size, panel, mode, cleaning):
    page = browser.new_page(viewport=dict(width=size[0], height=size[1]),
                            has_touch=True, service_workers='block')
    frame, report, _, calls, _, errors = fixture(page)
    frame.update(zoneEnabled=True, history=[], at=105)
    if cleaning:
        frame['state'].update(clean='cleaning', dock='not charging')
    if panel == 'version' or mode == 'notice':
        frame['build'] = 'bbbbbbbbbbbb'
    responses = dict(cube={'values': START, 'parts': [], 'pass': 'p'}, cubeSchedule=report,
                     cubeZones=dict(view='floor', dock=True, go=[], mop=[]),
                     cubeLog=dict(rows=[dict(at=1767000000000, seconds=600, area=12,
                                             kind='home', end='finished')]))
    held, stops = [], []
    wait_for = {'settings': 'cubeSet', 'schedule': 'cubeSchedule:toggle',
                'zones': 'cubeZone', 'log': 'cubeLog', 'version': 'read'}[panel]
    if mode == 'read':
        wait_for = dict(settings='cube', schedule='cubeSchedule:list', zones='cubeZones')[panel]
    pending = False

    def fake(route):
        q = route.request.post_data_json
        op = q['op']
        if op == 'control':
            stops.append(q['action'])
            return route.fulfill(json=dict(ack=True, at=110))
        name = op + (':' + q['do'] if op == 'cubeSchedule' else '')
        if pending and name == wait_for:
            held.append(route)
            return
        if op in responses:
            return route.fulfill(json=responses[op])
        return route.fallback()  # fixture intercepts all remaining requests

    page.route(SITE + 'floor', fake)
    page.evaluate('sync()')
    pending = mode == 'read'
    if panel in ('settings', 'log'):
        tab(page, 'Checks')
    if panel == 'settings':
        page.click('#cubeSettings summary')
        target = '#cubeRead' if pending else '.cubeRow[data-key=resume] [role=switch]'
    elif panel == 'log':
        page.click('#cleaningHistory summary')
        page.wait_for_selector('#cubeLog li')
        target = '#cubeLog button'
    elif panel == 'schedule':
        page.click(SUMMARY)
        target = '#scheduleBody [role=status]'
        if not pending:
            page.click('#scheduleBody [data-action=toggle]')
            target = '#scheduleBody [data-action=confirm]'
    elif panel == 'zones':
        page.click('#zoneTools button')
        target = '#zoneEditNote'
        if not pending:
            page.locator('#zoneAdd button').first.click()
            page.click('#zonePlace')
            target = '#zoneSave'
    else:
        target = '#getVersion'
    page.locator(target).evaluate("b=>b.scrollIntoView({block:'center'})")
    if mode in ('busy', 'notice'):
        pending = True
        if panel == 'version':
            # The update notice itself only reloads on demand. Hold the
            # next status read while the notice is in the viewport.
            page.evaluate('()=>{void sync()}')
        else:
            page.click(target)
    if pending:
        for _ in range(50):
            if held:
                break
            page.wait_for_timeout(20)
        assert len(held) == 1, (panel, mode, wait_for, errors, calls)
    if mode == 'notice':
        page.locator('#getVersion').evaluate("b=>b.scrollIntoView({block:'center'})")
    # Wait for layout, including the observer that controls the floating button.
    page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))')
    assert not errors and not calls and not stops, (panel, errors, calls, stops)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    hit = page.evaluate(HIT)
    if not hit:
        print('Deck Stop', page.locator('#deck [data-cmd=Stop]').bounding_box(),
              'floating hidden', page.is_hidden('#nearStop'))
    if hit:
        page.touchscreen.tap(*hit)
        until(page, "!!expect")
        assert stops == ['Stop'] and not errors, (panel, stops, errors)
    if pending:
        assert len(held) == 1
        pending = False
        held[0].fulfill(status=409, json=dict(error='Cancelled. Nothing was sent.'))
    page.close()
    return bool(hit)


def during_touch(browser, height, changed):
    """The status read finishes between finger down and finger up."""
    page = browser.new_page(viewport=dict(width=320, height=height),
                            has_touch=True, service_workers='block')
    frame, _, _, calls, _, errors = fixture(page)
    frame['state'].update(clean='cleaning', dock='not charging')
    frame['at'] = 105
    stops = []

    def fake(route):
        q = route.request.post_data_json
        if q['op'] == 'control':
            stops.append(q['action'])
            return route.fulfill(json=dict(ack=True, at=110))
        return route.fallback()

    page.route(SITE + 'floor', fake)
    page.evaluate('sync()')
    page.evaluate('scrollTo(0,0)')
    page.wait_for_timeout(100)
    assert page.is_hidden('#newVersion') and page.evaluate("remoteState.clean==='cleaning'")
    x, y = page.evaluate(HIT)
    touch = page.context.new_cdp_session(page)
    touch.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[dict(x=x, y=y)]))
    if changed:
        frame['build'] = 'bbbbbbbbbbbb'
    frame['at'] = 106
    page.evaluate('sync()')
    page.wait_for_timeout(100)
    after = page.evaluate(HIT)
    touch.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
    page.wait_for_timeout(500)
    assert not errors and not calls, (errors, calls)
    print('320 x', height, 'build changed', changed, 'Stop centre', [x, y], 'then', after,
          'commands', stops, flush=True)
    page.close()
    return stops == ['Stop']


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        failed = []
        for height in [720, 844]:
            for changed in [False, True]:
                if not during_touch(b, height, changed):
                    failed.append((320, height, 'Stop during refresh', changed))
        sizes = [] if '--notice-only' in sys.argv else [(320, 568), (1366, 768)]
        for size in sizes:
            for moving in [True, False]:
                for panel in ['settings', 'schedule', 'zones', 'log', 'version']:
                    modes = ['open', 'busy'] if panel in ('log', 'version') else ['open', 'read', 'busy']
                    if panel in ('settings', 'schedule', 'zones'):
                        modes.append('notice')
                    for mode in modes:
                        result = check(b, size, panel, mode, moving)
                        case = (size, 'cleaning' if moving else 'idle', panel, mode)
                        print('PASS' if result else 'OFFSCREEN', *case, flush=True)
                        # Idle with only a read is an observation. A pending
                        # change is cancellable before dispatch, even at rest.
                        write = mode in ('busy', 'notice') and panel in ('settings', 'schedule', 'zones')
                        if not result and (moving or write):
                            failed.append(case)
        b.close()
        assert not failed, failed
