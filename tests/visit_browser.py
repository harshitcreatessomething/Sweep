"""The owner's test record in Checks: starts only on a press, copies, and leaves with the owner."""
import os
from playwright.sync_api import sync_playwright
from schedule_page_browser import fixture, SITE


def check(browser, width, height, scheme):
    page = browser.new_page(viewport=dict(width=width, height=height), color_scheme=scheme, service_workers='block')
    _, _, _, _, _, errors = fixture(page)
    asked, state = [], dict(on=False)

    def fake(route):
        q = route.request.post_data_json
        if q['op'] != 'visit':
            return route.fallback()
        asked.append(q['do'])
        state['on'] = dict(start=True, end=False).get(q['do'], state['on'])
        return route.fulfill(json=dict(on=True, full=False, text='Sweep test\n    0.1  SENT   clean_V2 {act: "stop"}') if state['on'] else dict(on=False))

    page.route(SITE + 'floor', fake)
    page.locator('#tabs button', has_text='Checks').click()
    box = page.locator('#testRecord')
    box.wait_for(state='visible')
    assert not asked
    box.locator('summary').click()
    page.wait_for_function("document.querySelector('#testRecord [role=status]').textContent===''")
    page.get_by_role('button', name='Start recording').click()
    page.get_by_role('button', name='Copy record').click()
    field = box.locator('textarea')
    field.wait_for(state='visible')
    assert 'SENT   clean_V2' in field.input_value()
    page.wait_for_function("/Copied|Select the text/.test(document.querySelector('#testRecord [role=status]').textContent)")
    assert box.locator('button:visible').count() == 2
    for code in ('gu', 'de', 'en'):
        page.evaluate("code=>window.sweepLanguage(code)", code)
        page.wait_for_timeout(80)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), (width, code)
        assert code == 'en' or 'Record a test' not in box.inner_text(), code
    page.get_by_role('button', name='Delete record').click()
    page.get_by_role('button', name='Start recording').wait_for(state='visible')
    assert asked[-1] == 'end' and not field.is_visible() and field.input_value() == ''
    page.evaluate("setAccess('viewer');testRecord.role()")
    assert box.is_hidden() and not errors, errors
    page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for size in [(320, 640, 'dark'), (390, 844, 'light'), (1366, 900, 'light')]:
            check(b, *size)
            print(size, 'passed', flush=True)
        b.close()
