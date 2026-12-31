"""PR 38 browser regressions. All requests are fulfilled or blocked by Playwright."""
import os
import subprocess
import unittest
from playwright.sync_api import sync_playwright


class EraseReview(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = subprocess.check_output(['node', '-p', "require('./web-page.cjs').page()"]).decode()
        cls.tools = sync_playwright().start()
        cls.browser = cls.tools.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.tools.stop()

    def setUp(self):
        self.account = 'A'
        self.erase = []
        self.context = self.browser.new_context(service_workers='block', viewport=dict(width=390, height=844))
        self.addCleanup(self.context.close)
        self.context.route('**/*', self.stub)
        self.tab = self.open_page()

    def stub(self, route):
        if route.request.url == 'https://test.invalid/':
            return route.fulfill(content_type='text/html', body=self.html)
        if route.request.url != 'https://test.invalid/floor':
            return route.abort()
        payload = route.request.post_data_json
        if payload['op'] == 'session':
            return route.fulfill(json=dict(selected=True, binding=self.account, cacheId=self.account)
                                 if self.account else dict(login=True))
        if payload.get('binding') != self.account:
            return route.fulfill(status=401, json={})
        if payload['op'] == 'erase':
            self.erase.append(payload.get('binding'))
            account, self.account = self.account, None
            return route.fulfill(json=dict(erased=True, cacheIds=[account]))
        if payload['op'] == 'restoreMap':
            return route.fulfill(json=dict(accepted=True))
        if payload['op'] == 'read':
            return route.fulfill(json=dict(
                state=dict(clean='idle', dock='charging', battery=80), ticket='test', at=101,
                floor=dict(revision=1, rooms=[], walls=[], edits={}, at=100),
                coverage=dict(revision=1, rooms=[]), backup=dict(version='1', value='x' * 100)))
        return route.abort()

    def open_page(self):
        page = self.context.new_page()
        page.set_default_timeout(5000)
        page.goto('https://test.invalid/')
        page.wait_for_selector('#go')
        page.wait_for_function("!!localStorage.getItem('sweep.map.v1.A')")
        return page

    def consent(self):
        self.tab.locator('#tabs button', has_text='Checks').click()
        self.tab.click('#eraseData summary')
        self.tab.check('#eraseConfirm')
        self.assertTrue(self.tab.is_enabled('#eraseNow'))

    def test_session_recovery_invalidates_consent(self):
        self.consent()
        self.account = 'B'
        self.tab.evaluate('sync()')
        self.tab.wait_for_function("tabBinding==='B'")
        self.tab.locator('#tabs button', has_text='Checks').click()
        if self.tab.is_visible('#eraseNow') and self.tab.is_enabled('#eraseNow'):
            self.tab.click('#eraseNow')
            self.tab.wait_for_timeout(100)
        self.assertEqual(self.erase, [], 'Account A confirmation submitted an erase request for account B')
        self.assertFalse(self.tab.is_checked('#eraseConfirm'))

    def test_local_removal_failure_is_visible(self):
        self.consent()
        self.tab.evaluate("""() => {
          Storage.prototype.removeItem=()=>{throw new DOMException('Storage unavailable','SecurityError')}
        }""")
        self.tab.click('#eraseNow')
        self.tab.wait_for_function("""() => document.querySelector('#erasedNote')?.hidden===false ||
          /could not|unavailable|failed|clear|incomplete|remaining/i.test(document.querySelector('#eraseNote')?.textContent||'')""")
        self.assertEqual(self.erase, ['A'])
        remaining = self.tab.evaluate("localStorage.getItem('sweep.map.v1.A')")
        if remaining:
            self.assertRegex(self.tab.inner_text('body').lower(),
                             r'(could not|cannot|failed|incomplete|still stored|clear site data|unavailable).{0,90}(browser|local|map|storage|this device|copy)|clear site data',
                             'Old copy remains without a browser cleanup warning')

    def test_old_read_in_another_tab_cannot_restore_local_copy(self):
        peer = self.open_page()
        self.consent()
        peer.evaluate("""() => {
          const request = requestFloor
          window.held = null
          requestFloor = async (q, binding) => {
            const response = await request(q,binding)
            if (q.op==='read') await new Promise(done => window.held=done)
            return response
          }
          window.delayedRead=sync()
        }""")
        peer.wait_for_function('!!window.held')
        self.tab.click('#eraseNow')
        self.tab.wait_for_selector('#signin')
        self.assertEqual(self.erase, ['A'])
        self.assertIsNone(peer.evaluate("localStorage.getItem('sweep.map.v1.A')"))
        peer.evaluate('held();window.delayedRead')
        self.assertIsNone(peer.evaluate("localStorage.getItem('sweep.map.v1.A')"),
                          'A pre-deletion read in another tab recreated the browser backup')


if __name__ == '__main__':
    unittest.main(verbosity=2)
