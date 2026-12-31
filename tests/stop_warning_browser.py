"""Cross-server Stop uncertainty on the hosted page and in Siri. Only intercepted requests."""
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from stop_browser import REACH, open_page, tab, until

RISK = 'Another server may still move the Cube. Check it in person now.'
SENT, FAILED = 'Stop sent.', 'Stop not confirmed.'
VISIBLE = """['stopWarning','nearWarning'].some(id=>{
    const r=document.getElementById(id).getBoundingClientRect()
    return r.width&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth})"""


def check(browser, width, height):
    t = open_page(browser, width, height)
    reply = dict(ack=True, stopUncertain=True, at=110)
    status = 200

    def control(route):
        q = route.request.post_data_json
        if q['op'] != 'control':
            return route.fallback()
        t.writes.append(q['action'])
        return route.fulfill(status=status, json=reply)

    t.route('**/floor', control)
    warning = t.locator('#stopWarning[role=alert][aria-atomic=true]')
    t.click('#deck [data-cmd=Stop]')
    until(t, '!busy')
    assert warning.is_visible() and warning.text_content() == SENT+' '+RISK
    until(t, VISIBLE)
    # An idle sample alone cannot rule out a delayed command on the other server.
    t.frame['at'] = 120
    t.evaluate('sync()')
    assert warning.text_content() == SENT+' '+RISK
    tab(t, 'Checks')
    t.evaluate("document.querySelector('#eraseData').scrollIntoView({block:'end'})")
    until(t, '('+REACH+')()')
    if t.is_visible('#nearStop'):
        assert RISK in t.inner_text('#nearStop')
    assert t.writes == ['Stop']

    # An unconfirmed StopAll must never inherit the earlier acknowledgement.
    tab(t, 'Drive')
    reply.clear()
    reply.update(error='No confirmation. Check the Cube.', stopUncertain=True)
    status = 409
    t.click('#deck [data-cmd=Stop]')
    until(t, '!busy')
    assert t.writes == ['Stop', 'StopAll']
    assert warning.text_content() == FAILED+' '+RISK
    until(t, VISIBLE)
    assert t.inner_text('#feedback') == reply['error']
    status = 200
    assert t.evaluate("sweepShortcut('stop')") == FAILED+' '+RISK
    assert t.writes == ['Stop', 'StopAll', 'StopAll']
    # A subsequent acknowledged Stop without uncertainty settles this warning.
    tab(t, 'Checks')
    reply.clear()
    reply.update(ack=True, at=125)
    assert 'acknowledged' in t.evaluate("sweepShortcut('stop')")
    assert warning.text_content() == ''
    t.state['clean'] = 'error'
    t.frame.update(late='Stop', at=130, statusAgeMs=0)
    t.evaluate('sync()')
    assert warning.text_content() == RISK
    assert 'fault' in t.inner_text('#feedback')
    assert t.writes == ['Stop', 'StopAll', 'StopAll', 'Stop']
    # Neither a brake nor a pause can justify telling the user a Stop was sent.
    t.frame.pop('late')
    t.state['clean'] = 'cleaning'
    t.frame['at'] = 140
    t.evaluate('sync()')
    reply.update(stopUncertain=True)
    t.click('#go')
    until(t, '!busy')
    assert t.writes[-1] == 'Pause' and warning.text_content() == RISK
    tab(t, 'Drive')
    t.click('#pad [data-cmd=Brake]')
    until(t, '!busy')
    assert t.writes[-1] == 'Brake' and warning.text_content() == RISK
    tab(t, 'Checks')

    # Siri and the visible alert must agree in all supported languages.
    table = json.loads(Path('ios/Sweep.swiftpm/SweepText.json').read_text(encoding='utf8'))
    for index, language in enumerate(['fr', 'es', 'de', 'hi', 'gu']):
        t.evaluate('code=>sweepLanguage(code)', language)
        for ok, prefix in [(True, SENT), (False, FAILED)]:
            reply['ack'] = ok
            heard = t.evaluate("sweepShortcut('stop')")
            assert heard == table[prefix][index]+' '+table[RISK][index] == warning.text_content(), heard
            assert table[RISK][index] in t.evaluate("sweepShortcut('status')")
            assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
            until(t, VISIBLE)
            until(t, '('+REACH+')()')
    assert t.writes[4:] == ['Pause', 'Brake']+['Stop']*10
    t.evaluate('promptUser()')
    assert warning.text_content() == '' and t.is_hidden('#nearStop')
    assert not t.errors, t.errors
    t.close()


def check_pending_read(browser):
    t = open_page(browser, 390, 844)
    t.frame.update(late='Stop', statusAgeMs=0)
    t.evaluate('sync()')
    assert RISK in t.evaluate("sweepShortcut('status')")
    t.frame['statusAgeMs'] = 80000
    t.evaluate('sync()')
    assert t.evaluate("sweepShortcut('status')") == 'Wait for a fresh reading in Sweep.'

    # Hold a response which was already on its way when a clean Stop settled.
    held = []

    def hold(route):
        if route.request.post_data_json['op'] != 'read' or held:
            return route.fallback()
        held.append(route)

    t.route('**/floor', hold)
    until(t, '!reading')
    t.evaluate("()=>{window.pendingRead=sync()}")
    assert 'acknowledged' in t.evaluate("sweepShortcut('stop')")
    assert t.inner_text('#stopWarning') == ''
    held[0].fulfill(json=t.frame)
    t.evaluate('window.pendingRead')
    assert t.inner_text('#stopWarning') == ''
    # New information must still raise the warning, even with an idle reading.
    t.frame.update(at=120, statusAgeMs=0)
    t.evaluate('sync()')
    assert t.inner_text('#stopWarning') == RISK
    assert t.writes == ['Stop'] and not t.errors, (t.writes, t.errors)
    t.close()


def check_held_stop(browser, floating):
    t = open_page(browser, 320, 460 if floating else 568)
    t.state.update(clean='cleaning', dock='not charging')
    t.evaluate('sync()')
    # A warning must neither cover the main Stop nor pull the floating
    # Stop out from under the pointer as a longer translation wraps.
    if floating:
        t.evaluate("sweepLanguage('fr')")
    button = t.locator('#nearStop button' if floating else '#deck [data-cmd=Stop]')
    button.wait_for()
    box = button.bounding_box()
    t.mouse.move(box['x']+box['width']/2, box['y']+box['height']*(.8 if floating else .5))
    t.mouse.down()
    t.frame.update(late='Stop', at=105)
    t.evaluate('sync()')
    until(t, VISIBLE)
    t.mouse.up()
    until(t, '!busy')
    assert t.writes == ['Stop'] and not t.errors, (t.writes, t.errors)
    t.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for size in [(320, 568), (1366, 768)]:
            check(browser, *size)
            print('Stop uncertainty on screen and in Siri passed', *size)
        check_pending_read(browser)
        for floating in (False, True):
            check_held_stop(browser, floating)
        print('Stop during a delayed read or held press passed')
        browser.close()
