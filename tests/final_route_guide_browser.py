"""Offline walkthrough of the room and docking steps in FIRST-RUN-TOGETHER.md."""
import os

from playwright.sync_api import sync_playwright
from browser_checks import until
from schedule_page_browser import SITE, fixture


def check(browser, width):
    page = browser.new_page(viewport=dict(width=width, height=844), service_workers='block')
    frame, _, _, unexpected, _, errors = fixture(page, enabled=False)
    actions = []

    def fake(route):
        q = route.request.post_data_json
        if q['op'] != 'control':
            return route.fallback()
        actions.append(q['action'])
        return route.fulfill(json=dict(ack=True, at=frame['at'] + 1))

    page.route(SITE + 'floor', fake)
    page.locator('#tabs button', has_text='Route').click()
    page.locator('#targets button').nth(1).click()
    assert page.is_disabled('#compare')
    page.select_option('#baseRoom', '0')
    assert page.is_enabled('#compare')
    page.click('#compare')
    page.click('#reviewRun summary')
    assert page.is_disabled('#runNow')
    page.check('#runConsent')
    page.click('#runNow')
    until(page, "expect?.action === 'RoomRun'")
    frame['state'].update(clean='cleaning', dock='not charging', jobIds=['1'])
    frame['at'] += 2
    page.evaluate('sync()')
    until(page, "!expect && remoteState.clean === 'cleaning'")
    page.click('#deck [data-cmd=Stop]')
    until(page, "expect?.action === 'Stop'")
    frame['state'].update(clean='idle', jobIds=[])
    frame['at'] += 2
    page.evaluate('sync()')
    until(page, "!expect && remoteState.clean === 'idle' && remoteState.dock === 'not charging'")

    dock = page.locator('#deck [data-cmd=Dock]')
    assert page.is_visible('#routeView') and dock.is_disabled()
    page.locator('#tabs button', has_text='Clean').click()
    assert dock.is_enabled()
    assert actions == ['RoomRun', 'Stop'], actions
    assert not unexpected and not errors, (unexpected, errors)
    page.close()
    print(width, 'Compare needs a base. After Stop, Dock is disabled in Route and enabled in Clean.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in (320, 390, 820, 1366):
            check(browser, width)
        browser.close()
