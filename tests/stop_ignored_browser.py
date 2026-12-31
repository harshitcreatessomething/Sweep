"""An acknowledged Stop or Pause that new readings contradict is called out after eight seconds."""
import os
from playwright.sync_api import sync_playwright
from schedule_page_browser import fixture, SITE, until

STILL = 'The Cube has not confirmed that it stopped. Press Stop again or use the button on the Cube.'


def check(browser, width, action):
    page = browser.new_page(viewport=dict(width=width, height=844), service_workers='block')
    frame, _, _, _, _, errors = fixture(page)
    frame['state'].update(clean='cleaning', dock='not charging')
    frame['at'] = 100
    sent = []

    def fake(route):
        q = route.request.post_data_json
        if q['op'] != 'control':
            return route.fallback()
        sent.append(q['action'])
        return route.fulfill(json=dict(ack=True, at=frame['at']))

    page.route(SITE + 'floor', fake)
    page.evaluate('sync()')
    until(page, "remoteState?.clean==='cleaning'")

    def after(ms, clean='cleaning'):
        frame['at'] += ms
        frame['state']['clean'] = clean
        page.evaluate('sync()')
        until(page, "!reading")
        page.wait_for_timeout(60)
        return page.evaluate("document.body.innerText")

    page.locator('#deck [data-cmd=Stop]' if action == 'Stop' else '#go').click()
    until(page, '!!expect&&!reading')
    assert STILL not in after(5000), 'too early'
    assert STILL in after(3500)
    # A second press starts over. A Cube that then stops clears the warning.
    page.locator('#deck [data-cmd=Stop]').click()
    until(page, '!!expect&&!expect.still&&!reading')
    assert STILL not in after(2000, 'idle')
    assert sent == [action, 'Stop'] and not errors, (sent, errors)
    page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in (320, 1366):
            for action in ('Stop', 'Pause'):
                check(b, width, action)
                print(width, action, 'passed', flush=True)
        b.close()
