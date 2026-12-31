"""Exercise the public demo directly from About, with no server, session or robot."""
import json
import os
import subprocess

from playwright.sync_api import sync_playwright

SITE = 'https://test.invalid'
ABOUT = SITE + '/about'
DEMO = SITE + '/demo'


def check(browser, language):
    # Serve the real About document and the anonymous, plain-text demo payload.
    html, policy, demo = json.loads(subprocess.check_output(['node', '-e', """
      const {documents,aboutPolicy} = require('./public-pages.cjs')
      const {demo} = require('./web-page.cjs')
      const language = process.argv[1]
      process.stdout.write(JSON.stringify([documents({language})['/about'], aboutPolicy, demo()]))
    """, language]))
    page = browser.new_page(locale=language, offline=True, has_touch=True)
    page.set_default_timeout(8000)
    requests, errors = [], []
    fail_first = language == 'en'

    def serve(route):
        req = route.request
        requests.append(req.url)
        if req.method == 'GET' and req.url == ABOUT and req.resource_type == 'document':
            return route.fulfill(content_type='text/html; charset=utf-8', body=html,
                                 headers={'Content-Security-Policy': policy})
        if req.method == 'GET' and req.url == DEMO and req.resource_type == 'fetch':
            if fail_first and requests == [ABOUT, DEMO]:
                return route.fulfill(status=503, content_type='text/plain', body='Unavailable')
            return route.fulfill(content_type='text/plain; charset=utf-8', body=demo)
        return route.abort()

    page.context.route('**/*', serve)
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('websocket', lambda ws: errors.append('socket'))
    page.on('popup', lambda popup: errors.append('popup'))
    page.on('console', lambda msg: errors.append(msg.text) if msg.text.startswith('Blocked:') else None)
    page.add_init_script("""(() => {
        addEventListener('securitypolicyviolation', e => console.error('Blocked:' + e.violatedDirective))
        const download = window.fetch
        window.fetch = (...args) => {
            if (new Request(...args).credentials !== 'omit') console.error('Blocked:credentials')
            return download(...args)
        }
    })()""")
    page.goto(ABOUT)
    assert page.get_attribute('html', 'lang') == language
    assert not page.locator('script[src],iframe,form,input,#signin,#account').count()
    launch = page.locator('button#tryDemo')
    colors = set()
    for scheme in ('light', 'dark'):
        page.emulate_media(color_scheme=scheme)
        for width, height in [(1366, 768), (768, 1024), (1024, 530), (568, 320), (667, 375), (844, 390), (320, 568), (375, 667), (375, 812), (390, 844)]:
            page.set_viewport_size(dict(width=width, height=height))
            page.evaluate('document.fonts.ready')
            colors.add(page.evaluate('getComputedStyle(document.body).color'))
            assert page.evaluate("""() => document.documentElement.scrollWidth <= innerWidth &&
                document.documentElement.scrollHeight <= innerHeight + 1 &&
                [...document.querySelectorAll('a,#tryDemo,h1,h2,p,li')].every(el =>
                    !el.clientWidth || el.scrollWidth <= el.clientWidth + 1)"""), (language, scheme, width)
            assert launch.evaluate("""el => {
                const r = el.getBoundingClientRect()
                return r.height >= 44 && r.top >= 0 && r.bottom <= innerHeight &&
                    el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2))
            }"""), (language, scheme, width)
    assert len(colors) == 2
    assert requests == [ABOUT], requests
    expected = [ABOUT]
    if fail_first:
        launch.click()
        page.get_by_text('Could not open the demo.', exact=True).wait_for()
        assert page.url == ABOUT and not page.locator('#demoDialog[open],iframe').count()
        assert launch.evaluate('el => el === document.activeElement')
        expected.append(DEMO)
        assert requests == expected, requests

    # The second visit gets a fresh simulation from the same downloaded source.
    expected.append(DEMO)
    for visit in range(2):
        launch.click()
        iframe = page.wait_for_selector('#demoDialog[open] #demoFrame')
        assert 'allow-same-origin' not in iframe.get_attribute('sandbox').split()
        frame = iframe.content_frame()
        frame.wait_for_selector('#go[data-cmd=Start]')
        assert frame.get_attribute('html', 'lang') == language
        assert frame.evaluate("window.origin === 'null' && !!document.documentElement.dataset.demo")
        assert not frame.locator('#signin,input[type=password]').count()
        if not visit:
            frame.click('#go')
            frame.wait_for_selector('#go[data-cmd=Pause]')
        frame.click('#exitDemo')
        page.wait_for_selector('#demoFrame', state='detached')
        assert not page.locator('#demoDialog[open]').count()
        assert launch.evaluate('el => el === document.activeElement')
        assert page.url == ABOUT and requests == expected, requests
    assert not page.context.cookies() and page.evaluate('!localStorage.length && !sessionStorage.length')
    assert not errors, (language, errors)
    page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for code in ('en', 'fr', 'es', 'de', 'hi', 'gu'):
            check(browser, code)
        browser.close()
    print('About and isolated demo passed in six languages, 120 layouts, failed download and cached reopen.')
