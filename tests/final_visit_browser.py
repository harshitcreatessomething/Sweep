"""Offline visit regressions. Run from the repository root with Python Playwright.

All requests are intercepted by stop_browser.open_page or a narrower fake below.
The visibility events simulate lock and return, not an actual iOS suspension.
"""
import os
import unittest

from playwright.sync_api import sync_playwright

from browser_checks import until
from stop_browser import open_page, tab, REACH

STOP = '#deck [data-cmd="Stop"]'
FLOOR = 'https://test.invalid/floor'


def report(page, clean, at, battery=90):
    page.state.update(clean=clean, dock='not charging', battery=battery)
    page.frame.update(at=at)
    page.evaluate('sync()')


def restore(page, hold_stop=None):
    """A replacement server remembers one allowed Cube but has lost the old session."""
    seen = []
    refused = False

    def fake(route):
        nonlocal refused
        op = route.request.post_data_json['op']
        seen.append(op)
        if op == 'control' and hold_stop is not None:
            hold_stop.append(route)
            return
        if op in ('read', 'visit') and not refused:
            refused = True
            return route.fulfill(status=401, json={})
        if op == 'session':
            return route.fulfill(json=dict(binding='renewed', role='owner', selected=False,
                                           devices=[dict(name='Test', allowed=True, index=0, cacheId='c')]))
        if op == 'select':
            return route.fulfill(json=dict(selected=True, role='owner', cacheId='c'))
        if op == 'visit':
            return route.fulfill(json=dict(on=False))
        return route.fallback()

    page.route(FLOOR, fake)
    return seen


class Visit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def phone(self, moving=True):
        page = open_page(self.browser, 390, 844)
        self.addCleanup(page.close)
        self.addCleanup(self.assertEqual, page.errors, [])
        if moving:
            report(page, 'cleaning', 105)
        return page

    def test_first_start_then_stop_before_first_status(self):
        page = self.phone(moving=False)
        # Freshly loaded after a cold server gives a temporary gateway error.
        attempts = []

        def cold(route):
            if route.request.post_data_json['op'] == 'session':
                attempts.append('session')
                if len(attempts) == 1:
                    return route.fulfill(status=503, body='Waking')
            return route.fallback()

        page.route(FLOOR, cold)
        page.reload()
        page.wait_for_selector('#go:enabled')
        self.assertEqual(len(attempts), 2)
        self.assertEqual(page.writes, [])
        page.click('#go')
        until(page, "expect?.action==='Start'")
        page.click(STOP)
        until(page, "expect?.action==='Stop'")
        self.assertEqual(page.writes, ['Start', 'Stop'])
        self.assertIn('Checking', page.inner_text('#feedback'))
        report(page, 'idle', 120)
        self.assertIn('Idle', page.inner_text('#status'))

    def test_unlock_with_pending_read_keeps_stop(self):
        page = self.phone()
        held = []

        def fake(route):
            if route.request.post_data_json['op'] == 'read':
                held.append(route)
                return
            return route.fallback()

        page.route(FLOOR, fake)
        page.evaluate("""()=>{for (const hidden of [true,false]){
          Object.defineProperty(document,'hidden',{value:hidden,configurable:true})
          document.dispatchEvent(new Event('visibilitychange'))
        }}""")
        until(page, '!controlTicket && reading')
        self.assertTrue(page.evaluate(REACH))
        page.click(STOP)
        until(page, "expect?.action==='Stop'")
        self.assertEqual(page.writes, ['Stop'])
        held.pop().fulfill(json=page.frame)
        until(page, '!reading')
        self.assertIn('Checking', page.inner_text('#feedback'))

    def test_expired_sign_in_stop_refusal_has_physical_fallback(self):
        page = self.phone()
        page.refuse.add('control')
        page.route(FLOOR, lambda r: r.fulfill(json=dict(login=True, expired=True))
                   if r.request.post_data_json['op'] == 'session' else r.fallback())
        page.click(STOP)
        until(page, "main.hidden && $('error').textContent.includes('Stop was not sent')")
        self.assertIn('button on the Cube', page.inner_text('#error'))
        self.assertEqual(page.ops.count('control'), 1)
        self.assertEqual(page.writes, [])

    def assert_stop_restored(self, page, seen):
        # Let layout and the floating Stop observer settle, without forcing a poll.
        page.evaluate('()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        until(page, '!reading && !recovering')
        self.assertTrue(page.is_visible(STOP) or page.is_visible('#nearStop button'),
                        ('both Stops hidden', seen, page.inner_text('#error')))
        self.assertTrue(page.evaluate(REACH), ('Stop off screen or covered', seen))

    def test_restart_read_restores_stop_without_waiting_for_next_poll(self):
        page = self.phone()
        seen = restore(page)
        page.evaluate('sync()')
        self.assertIn('select', seen)
        self.assert_stop_restored(page, seen)

    def test_restart_during_visit_read_recovers_the_same_session(self):
        page = self.phone()
        tab(page, 'Checks')
        seen = restore(page)
        with page.expect_response(lambda r: r.url == FLOOR and r.request.post_data_json['op'] == 'visit'):
            page.click('#testRecord summary')
        until(page, "tabBinding==='renewed' || (main.hidden && $('error').textContent!=='')")
        self.assertEqual(page.writes, [])
        self.assert_stop_restored(page, seen)

    def test_lost_stop_reply_during_restart_remains_unconfirmed(self):
        page = self.phone()
        held = []
        seen = restore(page, held)
        with page.expect_event('requestfailed', predicate=lambda r: r.url == FLOOR and r.post_data_json['op'] == 'control'):
            with page.expect_request(lambda r: r.url == FLOOR and r.post_data_json['op'] == 'control'):
                page.click(STOP)
            page.evaluate('sync()')
            self.assertIn('select', seen)
            held.pop().abort()
        page.evaluate('sync()')  # next poll now reports Cleaning
        until(page, "job()==='running'")
        self.assertEqual(seen.count('control'), 1)
        self.assertTrue(page.evaluate(REACH))
        self.assertTrue(page.evaluate("""()=>[$('feedback'),document.querySelector('.doctorHome')].some(
          e=>e.offsetHeight && /unconfirmed|not confirmed|check the cube|power button|connection lost/i.test(e.innerText))"""),
                        (seen, page.inner_text('#status'), page.inner_text('#feedback')))

    def test_second_phone_does_not_still_say_idle_after_new_start(self):
        a, b = self.phone(), self.phone()
        b.click(STOP)
        until(b, "expect?.action==='Stop'")
        report(b, 'idle', 120)
        report(a, 'idle', 120)
        a.route(FLOOR, lambda r: r.fulfill(json=dict(ack=True, at=1500))
                if r.request.post_data_json['op'] == 'control' else r.fallback())
        until(a, "!$('go').disabled")
        a.click('#go')
        until(a, "expect?.action==='Start'")
        report(b, 'cleaning', 2600, 86)
        self.assertEqual(b.writes, ['Stop'])
        self.assertIn('Cleaning', b.inner_text('#status'))
        self.assertNotIn('Idle', b.inner_text('#feedback'))


if __name__ == '__main__':
    unittest.main(verbosity=2)
