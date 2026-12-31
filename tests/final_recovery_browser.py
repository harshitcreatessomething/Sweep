"""One interrupted read while a synthetic Cube is cleaning. All requests intercepted.

Run with Python Playwright from the repository root. Browser time stays paused
except while a session response is pending. No second poll can begin then.
"""
import os
import unittest

from playwright.sync_api import sync_playwright

from browser_checks import until
from stop_browser import open_page, REACH

# Check guidance the owner can actually see, not the text of hidden #error.
GUIDANCE = """()=>[...document.querySelectorAll('#error,#noStop,.doctorHome .doctorNext,#feedback,#account p,main p')]
 .some(e=>{
   const r=e.getBoundingClientRect()
   return r.width && r.height && r.top>=0 && r.bottom<=innerHeight &&
     e.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
     /power button|button on (it|the Cube)/i.test(e.innerText)
 })"""


class Recovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def interrupted(self, next_read, slow=False):
        page = open_page(self.browser, 390, 844)
        self.addCleanup(page.close)
        page.state.update(clean='cleaning', dock='not charging')
        page.clock.install(time=1775000000)
        page.clock.pause_at(1775000001)
        page.reload()
        until(page, "job()==='running' && !reading")
        self.assertTrue(page.evaluate(REACH))
        seen = []

        def server(route):
            op = route.request.post_data_json['op']
            seen.append(op)
            if op == 'read':
                if seen.count(op) == 1 or next_read == 401:
                    return route.fulfill(status=401, json={})
                if next_read == 'drop':
                    return route.abort()
                return route.fulfill(status=next_read, json=page.frame if next_read == 200 else {})
            if op == 'session':
                # Bound the test itself even if the page never stops reconnecting.
                if seen.count(op) > 4:
                    return route.fulfill(json=dict(login=True, expired=True))
                if slow:
                    page.clock.fast_forward(4100)
                device = dict(name='Test', allowed=True, index=0, cacheId='c')
                return route.fulfill(json=dict(selected=False, binding='new'+str(len(seen)),
                                               role='owner', devices=[device]))
            if op == 'select':
                return route.fulfill(json=dict(selected=True, role='owner', cacheId='c'))
            return route.fallback()

        page.route('https://test.invalid/floor', server)
        page.evaluate('sync()')
        until(page, '!reading && !recovering')
        self.assertEqual(page.errors, [])
        self.assertNotIn('control', seen)
        self.assertEqual(page.writes, [])
        return page, seen

    def test_clean_recovery(self):
        page, seen = self.interrupted(200)
        self.assertEqual(seen, ['read', 'session', 'select', 'read'])
        self.assertTrue(page.evaluate(REACH))

    def test_repeated_refusal_is_bounded(self):
        for slow in (False, True):
            with self.subTest(slow=slow):
                _, seen = self.interrupted(401, slow=slow)
                self.assertLessEqual(seen.count('session'), 2, seen)

    def test_failed_followup_has_visible_fallback(self):
        for response in (401, 503, 'drop'):
            with self.subTest(response=response):
                page, seen = self.interrupted(response)
                # The fixed bar is transparent during its initial CSS delay.
                page.wait_for_timeout(850)
                self.assertTrue(page.evaluate(REACH) or page.evaluate(GUIDANCE),
                                (seen, page.inner_text('#status'), page.is_visible('#error'),
                                 page.text_content('#error')))


if __name__ == '__main__':
    unittest.main(verbosity=2)
