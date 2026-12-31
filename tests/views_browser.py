"""Spot drawing, areas and replay need the flat map. Run them again with the 3D view switched on."""
import os
from playwright.sync_api import sync_playwright
from areas_browser import check_areas
from browser_checks import HTML, check_replay, until
from zone_browser import check_zone

def check_flat_at_once(t):
    # The first touch after Draw a spot must land on the flat map, not on the 3D picture.
    ring = [[0, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 0]]
    frame = dict(at=100, ticket='ticket', state=dict(clean='idle', dock='charging', battery=84), remoteEnabled=True, zoneEnabled=True,
                 coverage=dict(graph=5, floorVersion=1, revision=1, rooms=[dict(id='1', name='Hall')]),
                 floor=dict(revision=2, rooms=[dict(room='1', closed=True, points=ring)], walls=[], edits={}, at=90))

    def stub(r):
        if r.request.url == 'https://test.invalid/':
            return r.fulfill(content_type='text/html', body=HTML)
        return r.fulfill(json=dict(session=dict(selected=True, binding='test', cacheId='c'), read=frame, cubeLog=dict(rows=[]), visit=dict(on=False))[r.request.post_data_json['op']])
    t.route('**/*', stub)
    t.goto('https://test.invalid/')
    until(t, 'sweepSolid.read().shown&&!sweepSolid.read().moving')
    assert t.evaluate("document.querySelector('#zoneDraw').click(),!sweepSolid.read().shown&&!!document.querySelector('#zoneOverlay')")


if __name__ == '__main__':
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        for width in [390, 1366]:
            for check in (check_zone, check_areas, check_replay):
                page = b.new_page(viewport={'width': width, 'height': 844}, has_touch=True, service_workers='block')
                page.add_init_script("try{localStorage.setItem('sweep.view3d','1')}catch{}")
                check(page, width) if check is check_areas else check(page)
                # The 3D view returns by itself once the flat drawing is done.
                page.evaluate("clearZone();document.getElementById('replayClose')?.click()")
                until(page, "sweepSolid.read().shown||!document.querySelector('#solidToggle:not([hidden])')")
                print('3D with', check.__name__, width, 'passed', flush=True)
                page.close()
            page = b.new_page(viewport={'width': width, 'height': 844}, has_touch=True, service_workers='block')
            page.add_init_script("try{localStorage.setItem('sweep.view3d','1')}catch{}")
            check_flat_at_once(page)
            print('Flat map at once', width, 'passed', flush=True)
            page.close()
        b.close()
