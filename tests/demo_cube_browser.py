"""Settings, schedules, zones and the cleaning log inside the demo. The page has no network at all."""
import os
from playwright.sync_api import sync_playwright
from demo_browser import DEMO, GUARDS

SITE = 'https://test.invalid/'


def check(t, shots=None):
    t.set_default_timeout(6000)
    seen, errors = [], []
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.on('console', lambda m: errors.append(m.text) if m.text.startswith('Demo boundary:') else None)
    t.on('dialog', lambda d: errors.append(d.message))
    t.route('**/*', lambda r: (seen.append(r.request.url), r.fulfill(content_type='text/html', body=DEMO) if r.request.url == SITE else r.abort()))
    t.goto(SITE)
    t.wait_for_selector('#go')
    t.wait_for_function('!!floor')
    tab = lambda name: t.locator('#tabs button', has_text=name).click()
    ready = lambda text: t.wait_for_function("text=>document.querySelector('#cubeNote').textContent.includes(text)&&!document.querySelector('#cubeRead').disabled", arg=text)

    tab('Checks')
    t.locator('#cubePart summary').click()
    t.wait_for_selector('.cubeRow')
    assert t.locator('.cubeRow').count() == 9
    row = lambda key: t.locator(f'.cubeRow[data-key={key}]')
    row('childLock').get_by_role('switch').click()
    ready('Confirmed by your Cube')
    row('volume').locator('input').press('ArrowRight')
    ready('Confirmed by your Cube')
    t.locator('#cubeJobs button', has_text='Find my Cube').click()
    ready('play a sound')
    t.locator('#cubeParts button').nth(2).click()
    t.locator('#cubeAsk [data-yes]').click()
    t.wait_for_function("document.querySelectorAll('#cubeParts button small')[2].textContent==='100%'")
    t.locator('#cubeRead').click()
    t.wait_for_function("!document.querySelector('#cubeRead').disabled")
    assert row('childLock').get_by_role('switch').get_attribute('aria-checked') == 'true' and row('volume').locator('output').inner_text() == '5'

    # The log lists what Sweep's own history does not have.
    t.locator('#cleaningHistory summary').click()
    t.wait_for_selector('#cubeLog li')
    assert t.locator('#cubeLog li').count() == 2, t.locator('#cubeLog').inner_text()

    tab('Clean')
    t.locator('#cubeSchedules > summary').click()
    t.wait_for_selector('#scheduleBody time')
    t.locator('#scheduleBody [data-action=add]').click()
    t.locator('#scheduleBody input[type=time]').fill('07:45')
    for day in (0, 6):
        t.locator(f'#scheduleBody [data-day="{day}"]').click()
    t.locator('#scheduleBody [data-action=review]').click()
    t.locator('#scheduleBody [data-action=confirm]:not([disabled])').click()
    t.wait_for_function("[...document.querySelectorAll('#scheduleBody time')].some(e=>e.textContent==='07:45')")
    assert t.locator('#scheduleBody time').count() == 3
    t.locator('#scheduleBody li', has_text='07:45').locator('[data-action=delete]').click()
    t.locator('#scheduleBody [data-action=confirm]:not([disabled])').click()
    t.wait_for_function("document.querySelectorAll('#scheduleBody time').length===2")

    tab('Rooms')
    assert t.locator('#mapZoneList li').count() == 3, t.locator('#mapZones').inner_text()
    t.get_by_role('button', name='Edit zones').click()
    t.wait_for_selector('#zoneEditRows button')
    assert t.locator('#zoneEditRows button').count() == 3
    t.locator('#zoneAdd button[data-kind=mop]').first.click()
    t.locator('#zonePlace').click()
    if shots:
        t.wait_for_timeout(300)
        t.screenshot(path=shots)
    t.locator('#zoneSave').click()
    t.wait_for_function("document.querySelectorAll('#zoneEditRows button').length===4&&document.querySelectorAll('#mapZoneList li').length>=3")
    t.locator('#zoneEditRows button').first.click()
    t.locator('#zoneDelete').click()
    t.locator('#zoneGone').click()
    t.wait_for_function("document.querySelectorAll('#zoneEditRows button').length===3")
    t.locator('#zoneEditDone').click()
    assert t.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not errors and seen == [SITE], (errors, seen)


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None, args=['--no-sandbox'])
        for width, height in [(390, 844), (320, 640), (1366, 900)]:
            page = browser.new_page(viewport=dict(width=width, height=height))
            check(page, f'/tmp/show/demo-cube-{width}.png' if os.path.isdir('/tmp/show') else None)
            page.close()
            print('Demo settings, schedules, log and zones passed', width, flush=True)
        browser.close()
