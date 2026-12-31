"""A Cube that prepares at its station calls itself idle. The page must not call that a failed
start, must keep Clean all closed and Stop open, and must not call it stopped."""
import os
from playwright.sync_api import sync_playwright
from schedule_page_browser import fixture, SITE, until

READY = 'The Cube is getting ready at its station. It can leave the dock at any moment. Do not press again.'
BUSY = 'The Cube accepted Stop but is still busy at its station. It can still leave the dock. Stay beside it.'


def check(browser, width):
    page = browser.new_page(viewport=dict(width=width, height=844), service_workers='block')
    page.clock.install()
    frame, _, _, _, _, errors = fixture(page)
    frame['state'].update(clean='idle', dock='charging')
    frame['at'] = 100
    sent = []

    def fake(route):
        q = route.request.post_data_json
        if q['op'] != 'control':
            return route.fallback()
        sent.append(q['action'])
        return route.fulfill(json=dict(ack=True, at=frame['at']))

    page.route(SITE + 'floor', fake)

    def after(ms, **state):
        frame['at'] += ms
        frame['state'].update(state)
        if not state.get('preparing', True):
            frame['state'].pop('preparing', None)
        page.clock.run_for(ms)
        page.evaluate('sync()')
        until(page, '!reading')
        page.wait_for_timeout(60)
        return page.locator('#feedback').inner_text()

    after(1000)
    until(page, "!document.querySelector('#go').disabled")
    page.locator('#go').click()
    until(page, '!!expect&&!reading')
    for _ in range(20):
        assert after(5000, preparing=True) == READY
        assert page.locator('#go').is_disabled()
        assert page.locator('#deck [data-cmd=Stop]').is_enabled()
        assert 'Getting ready' in page.locator('#status').inner_text()
    page.locator('#deck [data-cmd=Stop]').click()
    until(page, "expect?.action==='Stop'&&!reading")
    for _ in range(8):
        assert after(5000) == BUSY
    assert BUSY not in after(5000, preparing=False)
    page.locator('#go').click()
    until(page, "expect?.action==='Start'&&!reading")
    assert after(5000, preparing=True) == READY
    after(5000, preparing=False)
    assert 'Cleaning started' in after(5000, clean='cleaning', dock='not charging')
    # Without a busy station the old answer still comes after 25 seconds.
    page.locator('#deck [data-cmd=Stop]').click()
    after(5000, clean='idle', dock='charging')
    page.locator('#go').click()
    until(page, "expect?.action==='Start'&&!reading")
    text = ''
    for _ in range(6):
        text = after(5000) or text
    assert text.startswith('The Cube did not start.'), text
    assert sent == ['Start', 'Stop', 'Start', 'Stop', 'Start'] and not errors, (sent, errors)
    page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in (320, 390, 1366):
            check(b, width)
            print(width, 'passed', flush=True)
        b.close()
