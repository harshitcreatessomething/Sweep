"""A press that begins on Stop is one Stop, also when the page moves under the finger. Synthetic frames only."""
import os
from playwright.sync_api import sync_playwright
from schedule_page_browser import fixture, SITE

CENTRE = """()=>{for(const b of document.querySelectorAll('[data-cmd=Stop]')){const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
  if(r.width&&b.contains(document.elementFromPoint(x,y)))return [x,y]}}"""


def check(browser, kind):
    t = browser.new_page(viewport=dict(width=390, height=844), has_touch=True, service_workers='block')
    frame, _, _, calls, _, errors = fixture(t)
    frame['state'].update(clean='cleaning', dock='not charging')
    frame['at'] = 105
    sent = []

    def fake(route):
        q = route.request.post_data_json
        if q['op'] == 'control':
            sent.append(q['action'])
            return route.fulfill(json=dict(ack=True, at=110))
        return route.fallback()

    t.route(SITE + 'floor', fake)
    t.evaluate('sync()')
    t.wait_for_function("remoteState.clean==='cleaning'")
    touch = t.context.new_cdp_session(t)

    def down(x, y):
        if kind == 'mouse':
            t.mouse.move(x, y)
            return t.mouse.down()
        touch.send('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[dict(x=x, y=y)]))

    def up(x=None, y=None):
        if kind == 'mouse':
            if x:
                t.mouse.move(x, y)
            return t.mouse.up()
        if x:
            touch.send('Input.dispatchTouchEvent', dict(type='touchMove', touchPoints=[dict(x=x, y=y)]))
        touch.send('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))

    def press(change='', slide=None, wait=80):
        sent.clear()
        t.evaluate("window.strange=0;document.querySelector('#shift')?.remove();expect=null;busy=false;buttons()")
        t.wait_for_timeout(700)
        x, y = t.evaluate(CENTRE)
        down(x, y)
        if change:
            t.evaluate(change, [x, y])
        t.wait_for_timeout(wait)
        up(*(slide and (x + slide[0], y + slide[1]) or ()))
        t.wait_for_timeout(500)
        return list(sent)

    push = "()=>{const d=document.createElement('div');d.id='shift';d.style.height='107px';main.before(d)}"
    cover = """([x,y])=>{const b=document.createElement('button');b.id='shift';b.textContent='Other';b.onclick=()=>window.strange++
      b.style.cssText='position:fixed;z-index:999;width:90px;height:90px;left:'+(x-45)+'px;top:'+(y-45)+'px';document.body.append(b)}"""
    dock = """([x,y])=>{const b=document.querySelector('#deck [data-cmd=Dock]').cloneNode(true);b.id='shift';b.disabled=false
      b.style.cssText='position:fixed;z-index:999;width:90px;height:90px;left:'+(x-45)+'px;top:'+(y-45)+'px';document.querySelector('#deck').append(b)}"""
    assert press() == ['Stop']
    assert press(wait=1500) == ['Stop'], 'a long press'
    assert press(push) == ['Stop'], 'the page moved down'
    assert press(cover) == ['Stop'] and not t.evaluate('window.strange'), 'something else came under the finger'
    assert press(dock) == ['Stop'], 'another command came under the finger'
    assert press(push, wait=1500) == ['Stop'], 'a long press on a moving page'
    if kind == 'mouse':
        assert press(slide=(0, 120)) == [], 'the pointer left on purpose'
    # Two real presses are two decisions. A key and assistive technology still work at once.
    first = press()
    x, y = t.evaluate(CENTRE)
    down(x, y); up()
    t.wait_for_timeout(300)
    assert first == ['Stop'] and sent == ['Stop', 'Stop'], sent
    sent.clear()
    t.evaluate("document.querySelector('#deck [data-cmd=Stop]').click()")
    t.focus('#deck [data-cmd=Stop]')
    t.keyboard.press('Enter')
    t.wait_for_timeout(300)
    assert len(sent) >= 1 and set(sent) == {'Stop'}, sent
    assert not errors and not calls, (errors, calls)
    t.close()
    print('Stop on a moving page passed', kind, flush=True)


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for kind in ('mouse', 'touch'):
            check(b, kind)
        b.close()
