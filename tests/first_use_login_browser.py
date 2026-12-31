"""Offline checks for the sign-in and Cube picker screens on a small phone."""
import os
import sys
import unittest

from playwright.sync_api import sync_playwright
from browser_checks import HTML


class FirstUseLogin(unittest.TestCase):
    webkit = False

    @classmethod
    def setUpClass(cls):
        p = sync_playwright().start()
        cls.addClassCleanup(p.stop)
        cls.browser = p.webkit.launch() if cls.webkit else p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        cls.addClassCleanup(cls.browser.close)

    def open_account(self, session):
        page = self.browser.new_page(viewport=dict(width=320, height=568), is_mobile=True,
                                     has_touch=True, service_workers='block')
        self.addCleanup(page.close)

        def stub(route):
            req = route.request
            if req.url == 'https://test.invalid/':
                return route.fulfill(content_type='text/html', body=HTML)
            if req.url == 'https://test.invalid/floor':
                if req.post_data_json['op'] == 'session':
                    return route.fulfill(json=session)
                if req.post_data_json['op'] == 'login':
                    return route.fulfill(status=400, json=dict(error='Check your account, region and password.'))
            return route.abort()

        page.route('**/*', stub)
        page.goto('https://test.invalid/')
        return page

    def test_sign_in(self):
        page = self.open_account(dict(login=True))
        page.wait_for_selector('#signin')
        for css in ('#signin .remember', '#signin button', '#account summary'):
            with self.subTest(target=css):
                rect = page.locator(css).bounding_box()
                self.assertGreaterEqual(rect['height'], 44)
                self.assertGreaterEqual(rect['y'], 0)
                self.assertLessEqual(rect['y'] + rect['height'], 568)
        page.tap('#account summary')
        self.assertTrue(page.is_visible('#account details small'))
        self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), 320)

    def test_sign_in_error(self):
        page = self.open_account(dict(login=True))
        page.fill('[name=email]', 'sample@example.invalid')
        page.fill('[name=password]', 'synthetic')
        page.fill('[name=country]', 'ca')
        page.tap('#signin button')
        page.wait_for_selector('#error')
        rect = page.locator('#error').bounding_box()
        self.assertGreaterEqual(rect['y'], 0)
        self.assertLessEqual(rect['y'] + rect['height'], 568)

    def test_long_nickname(self):
        nickname = 'LongName' + 'A' * 32
        devices = [dict(name=name, allowed=True, index=i) for i, name in enumerate(('Kitchen', nickname))]
        page = self.open_account(dict(binding='test', devices=devices))
        choice = page.get_by_role('button', name=nickname)
        choice.wait_for()
        self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), 320)
        self.assertTrue(choice.evaluate('el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight'))


if __name__ == '__main__':
    if '--webkit' in sys.argv:
        FirstUseLogin.webkit = True
        sys.argv.remove('--webkit')
    result = unittest.main(exit=False).result
    print('First-use login', 'passed' if result.wasSuccessful() else 'FAIL', flush=True)
    sys.exit(not result.wasSuccessful())
