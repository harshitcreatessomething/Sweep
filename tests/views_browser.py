"""Spot drawing, areas and replay need the flat map. Run them again with the 3D view switched on."""
import os
from playwright.sync_api import sync_playwright
from areas_browser import check_areas
from browser_checks import check_replay, until
from zone_browser import check_zone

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
        b.close()
