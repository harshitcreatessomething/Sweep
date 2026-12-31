"""What the web page tells the iOS app when a session ends. Synthetic page and replies only."""
import json
import os
from playwright.sync_api import sync_playwright
from browser_checks import HTML

HOOK = "window.webkit={messageHandlers:{sweepFrame:{postMessage:v=>console.log('native '+JSON.stringify(v&&typeof v==='object'?'frame':v))}}}"


def check(t, leave):
    sent, errors, state = [], [], dict(open=True, asleep=False)
    t.set_default_timeout(5000)
    t.on('pageerror', lambda e: errors.append(str(e)))
    t.on('console', lambda m: sent.append(json.loads(m.text[7:])) if m.text.startswith('native ') else None)
    t.add_init_script(HOOK)
    frame = dict(at=100, statusAgeMs=0, ticket='t', remoteEnabled=True, state=dict(clean='idle', dock='charging', battery=70),
                 floor=None, history=[], coverage=dict(revision=1, rooms=[]))

    def stub(r):
        if r.request.url.split('#')[0] == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        if r.request.url != 'https://test.invalid/floor':
            return r.abort()
        op = r.request.post_data_json['op']
        if op == 'read' and state['asleep']:
            state['asleep'] = False
            return r.fulfill(status=401, json={})
        if op in ('erase', 'logout'):
            state['open'] = False
            return r.fulfill(json=dict(erased=True, cacheIds=['c']))
        if op == 'session':
            return r.fulfill(json=dict(selected=True, binding='b', cacheId='c') if state['open'] else dict(login=True))
        return r.fulfill(json=frame)

    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    t.wait_for_function('!main.hidden&&!reading')
    assert sent[-1] == 'frame' and None not in sent, sent
    # A server that slept clears the shared copy and must not end the opt-in.
    state['asleep'] = True
    del sent[:]
    t.evaluate('sync()')
    t.wait_for_function('!main.hidden&&!reading&&!recovering')
    t.evaluate('sync()')
    assert None in sent and sent[-1] == 'frame' and 'signedOut' not in sent, sent
    del sent[:]
    if leave == 'erase':
        t.locator('#tabs button', has_text='Checks').click()
        t.click('#eraseData summary')
        t.check('#eraseConfirm')
        t.click('#eraseNow')
    else:
        t.click('#signout')
    t.wait_for_selector('#signin')
    # Before the next page loads, so a failed reload cannot leave a widget behind.
    first = sent.index('signedOut')
    assert sent[first-1] is None and 'frame' not in sent[first:], sent
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for leave in ('erase', 'logout'):
            page = browser.new_page(viewport=dict(width=390, height=844), has_touch=True, service_workers='block')
            check(page, leave)
            print('Native session end passed', leave, flush=True)
            page.close()
        browser.close()
