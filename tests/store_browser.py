"""Offline checks of the public links. No live browser or robot requests."""
import json
import os
import subprocess
from playwright.sync_api import sync_playwright


def render(expression):
    return subprocess.check_output(['node', '-p', expression]).decode()


pages = json.loads(render("JSON.stringify(require('./public-pages.cjs').documents({archive:true,render:true}))"))
pages['/'] = render("require('./web-page.cjs').page()")
origin = 'https://test.invalid'


def check(browser, width, theme):
    context = browser.new_context(viewport=dict(width=width, height=700), color_scheme=theme, service_workers='block')
    context.set_default_timeout(5500)
    requests = []

    def stub(route):
        path = route.request.url.removeprefix(origin)
        if path in pages:
            return route.fulfill(content_type='text/html', body=pages[path])
        if path == '/floor':
            requests.append(route.request.post_data_json['op'])
            return route.fulfill(json=dict(login=True))
        return route.abort()

    context.route('**/*', stub)
    login = context.new_page()
    login.goto(origin + '/')
    login.wait_for_selector('#signin')
    login.fill('[name=email]', 'test@example.invalid')
    for path in ['/privacy', '/support']:
        link = login.locator('#account a[href="' + path + '"]')
        assert link.bounding_box()['height'] >= 44
        with login.expect_popup() as popup:
            link.click()
        info = popup.value
        info.wait_for_selector('h1')
        assert info.url == origin + path and info.evaluate('!window.opener')
        assert 'not affiliated' in info.inner_text('footer')
        assert info.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if path == '/support':
            info.locator('details').last.locator('summary').click()
            info.click('a[href="/privacy#delete"]')
            info.wait_for_selector('#delete')
        assert 'Delete my Sweep data' in info.inner_text('#delete')
        info.close()
        assert login.input_value('[name=email]') == 'test@example.invalid'
    assert requests == ['session'], requests
    context.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for size in [320, 390, 820, 1366]:
            for theme in ['light', 'dark']:
                check(browser, size, theme)
                print('Passed', size, theme, flush=True)
        browser.close()
