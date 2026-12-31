"""Rehearse one moving Cube and one phone. Playwright intercepts all HTTP.
Run from the repository root. The replacement server knows the same owner.
"""
import os
import unittest

from playwright.sync_api import sync_playwright

from browser_checks import until
from stop_browser import open_page, REACH, tab

# A hidden or offscreen warning cannot replace a button the owner can tap.
VISIBLE = """()=>[...document.querySelectorAll('#error,#noStop,.doctorNext,#feedback,main p')].some(e=>{
 const r=e.getBoundingClientRect()
 return r.width>0 && r.height>0 && r.top>=0 && r.bottom<=innerHeight &&
   /power button|button on (it|the Cube)/i.test(e.innerText)
})"""


class Bar(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def interrupt(self, trigger, size=(390, 844)):
        page = open_page(self.browser, *size)
        self.addCleanup(page.close)
        page.click('#go')
        until(page, "expect?.action==='Start'")
        page.state.update(clean='cleaning', dock='not charging')
        page.frame.update(at=200)
        page.evaluate('sync()')
        until(page, "job()==='running' && !expect")
        seen, held = [], []

        def server(route):
            q = route.request.post_data_json
            op = q['op']
            seen.append(op)
            if op == trigger and seen.count(op) == 1:
                return route.fulfill(status=401, json={})
            if op == 'session':
                device = dict(name='Test', allowed=True, index=0, cacheId='c')
                return route.fulfill(json=dict(role='owner', binding='new', selected=False, devices=[device]))
            if op == 'select':
                return route.fulfill(json=dict(selected=True, role='owner', cacheId='c'))
            if op == 'read' and 'select' in seen and not held:
                held.append(route)
                return
            return route.fallback()

        page.route('https://test.invalid/floor', server)
        with page.expect_request(lambda r: r.url.endswith('/floor') and
                                 r.post_data_json.get('binding') == 'new' and r.post_data_json['op'] == 'read'):
            if trigger == 'control':
                page.click('#deck [data-cmd=Stop]')
            elif trigger == 'visit':
                tab(page, 'Checks')
                page.click('#testRecord summary')
            elif trigger == 'reload':
                page.reload()
            else:
                page.evaluate('()=>{void sync()}')
        until(page, "reading && tabBinding==='new'")
        page.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        self.assertEqual(len(held), 1)
        return page, held[0], seen

    def check(self, trigger):
        page, pending, seen = self.interrupt(trigger)
        with self.subTest(stage='awaiting first restored status'):
            self.assertTrue(page.evaluate(REACH) or page.evaluate(VISIBLE), seen)
            said = 'Stop was not sent' if trigger == 'control' else 'Stop is not ready yet'
            self.assertIn(said, page.inner_text('#noStop'))
        pending.fulfill(status=503, json={})
        until(page, '!reading && !recovering')
        with self.subTest(stage='first restored status failed'):
            self.assertTrue(page.evaluate(REACH) or page.evaluate(VISIBLE), seen)
        page.evaluate('sync()')
        until(page, "job()==='running' && !reading")
        self.assertTrue(page.evaluate(REACH))
        self.assertTrue(page.is_hidden('#noStop'))
        self.assertEqual(seen.count('control'), int(trigger == 'control'))
        self.assertEqual(page.writes, ['Start'])  # refused Stop was never replayed
        self.assertEqual(page.errors, [])

    def test_stop_refused(self):
        self.check('control')

    def test_visit_refused(self):
        self.check('visit')

    def test_read_refused(self):
        self.check('read')

    def test_cold_reload_while_cleaning(self):
        self.check('reload')

    def test_small_phone_scrolled_after_failed_read(self):
        page, pending, _ = self.interrupt('read', (320, 568))
        pending.fulfill(status=503, json={})
        until(page, '!reading && !recovering')
        self.assertTrue(page.evaluate(VISIBLE))
        page.evaluate("scrollTo(0,document.body.scrollHeight)")
        self.assertTrue(page.evaluate(REACH) or page.evaluate(VISIBLE), page.locator('#noStop').bounding_box())


if __name__ == '__main__':
    unittest.main(verbosity=2)
