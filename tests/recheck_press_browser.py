"""Real browser input on an intercepted Sweep page. Run from the repository root."""
import os
from playwright.sync_api import sync_playwright
from schedule_page_browser import fixture, SITE
from stop_panels_browser import HIT


def check(browser, width):
    page = browser.new_page(viewport=dict(width=width, height=844), has_touch=True, service_workers='block')
    frame, _, _, calls, _, errors = fixture(page)
    frame['state'].update(clean='cleaning', dock='not charging')
    frame['at'] = 105
    sent, failed = [], []

    def fake(route):
        q = route.request.post_data_json
        if q['op'] == 'control':
            sent.append((q['action'], q['binding']))
            return route.fulfill(json=dict(ack=True, at=110))
        return route.fallback()

    page.route(SITE + 'floor', fake)
    page.evaluate('sync()')
    page.wait_for_function("remoteState.clean==='cleaning'")
    session = page.context.new_cdp_session(page)

    def touch(kind, *points):
        session.send('Input.dispatchTouchEvent', dict(type='touch' + kind, touchPoints=[
            dict(id=i, x=x, y=y) for i, x, y in points]))

    def start():
        sent.clear()
        page.evaluate("scrollTo(0,0)")
        page.wait_for_timeout(100)
        return page.evaluate(HIT)

    def expect(label, count):
        page.wait_for_timeout(360)
        print(width, label, sent, flush=True)
        if sent != [('Stop', 'test')] * count:
            failed.append((width, label, list(sent)))
        assert not calls and not errors, (calls, errors)

    x, y = start()
    page.touchscreen.tap(x, y)
    page.touchscreen.tap(*page.evaluate(HIT))
    expect('two separate taps', 2)

    start()
    page.focus('#deck [data-cmd=Stop]')
    for _ in range(4):
        page.keyboard.down('Enter')
    page.keyboard.up('Enter')
    expect('held Enter', 1)

    start()
    page.keyboard.press('Space')
    page.keyboard.press('Enter')
    expect('Space then Enter', 2)

    x, y = start()
    page.mouse.click(x, y, button='right')
    expect('context menu', 0)

    x, y = start()
    page.mouse.click(x, y, button='middle')
    expect('middle click', 0)

    x, y = start()
    touch('Start', (1, x, y))
    touch('Cancel')
    expect('cancelled gesture', 0)

    x, y = start()
    touch('Start', (1, x, y))
    touch('Start', (1, x, y), (2, 10, 15))
    touch('End')
    expect('second finger rests outside Stop', 1)

    x, y = start()
    touch('Start', (1, 10, 15))
    touch('Start', (1, 10, 15), (2, x, y))
    touch('End')
    expect('Stop with another finger already down', 1)

    # A different selected Cube signs in through another tab during the gesture.
    x, y = start()
    touch('Start', (1, x, y))

    def change(route):
        q = route.request.post_data_json
        if q['op'] == 'read' and q['binding'] == 'test':
            return route.fulfill(status=401, json={})
        if q['op'] == 'session':
            return route.fulfill(json=dict(binding='new', role='owner', cacheId='other', selected=True))
        return route.fallback()

    page.route(SITE + 'floor', change)
    page.evaluate('sync()')
    page.wait_for_function("tabBinding==='new'&&!reading")
    page.evaluate('sync()')
    page.wait_for_function("remoteState?.clean==='cleaning'&&!reading")
    touch('End')
    expect('release after selected Cube changed', 0)

    page.close()
    return failed


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        result = check(b, 320) + check(b, 1366)
        b.close()
        assert not result, result
