"""Every room keeps a number on a small phone, and the Cube's dot is never cut off. Made-up home."""
import os
from playwright.sync_api import sync_playwright
from schedule_page_browser import fixture, until

box = lambda room, a, b, c, d: dict(room=room, closed=True, points=[[a, b], [c, b], [c, d], [a, d], [a, b]])
# Small rooms sit on both sides of a narrow corridor, so their numbers crowd its middle.
HOME = [box('0', 0, 0, 900, 3000), box('1', 900, 0, 1500, 6000), box('2', 1500, 0, 2400, 3000),
        box('3', 0, 2600, 900, 3400), box('4', 1500, 2600, 2400, 3400), box('5', -4000, 0, 0, 6000)]

PINS = """()=>[...document.querySelectorAll('#plan circle')].map(c=>{const b=c.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2,b.width/2]})"""
TEXT = """()=>[...document.querySelectorAll('#plan text')].map(t=>t.textContent)"""
DOT = """()=>{const m=marker.getBoundingClientRect(),c=document.querySelector('#canvas').getBoundingClientRect();
 return [marker.hidden,m.left-c.left,m.top-c.top,c.right-m.right,c.bottom-m.bottom]}"""


def check(browser, width):
    page = browser.new_page(viewport=dict(width=width, height=780), service_workers='block')
    frame, _, _, _, _, errors = fixture(page)
    rooms = [dict(id=r['room'], name='') for r in HOME]
    frame['floor'].update(revision=2, rooms=HOME, edits={})
    frame['coverage'].update(revision=2, floorVersion=2, graph=3, rooms=rooms)
    page.evaluate('sync()')
    until(page, 'floor?.rooms?.length===6&&!reading')
    shown = [t for t in page.evaluate(TEXT)]
    for number in range(1, 7):
        assert any(t in (str(number), f'Room {number}') for t in shown), (width, number, shown)
    pins = page.evaluate(PINS)
    for i, (x, y, r) in enumerate(pins):
        for a, b, q in pins[:i]:
            assert ((x-a)**2+(y-b)**2)**.5 >= r+q-1, (width, 'numbers overlap')
    # The Cube stands outside the floor that it reached, on each side.
    frame['coverage'].update(survey=dict(area=12, loose=[[0, y, 30] for y in range(20)]))
    for x, y in ((1500, -150), (1500, 2150), (-150, 900), (3150, 900), (1500, 900)):
        frame['location'] = dict(x=x, y=y, age=0)
        frame['coverage']['revision'] += 1
        page.evaluate('sync()')
        until(page, '!reading')
        page.evaluate('showTravel=true;render();paint();positionView()')
        hidden, *room = page.evaluate(DOT)
        assert not hidden and min(room) >= 0, (width, x, y, hidden, room)
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in (320, 393, 430, 1366):
            check(b, width)
            print(width, 'passed', flush=True)
        b.close()
