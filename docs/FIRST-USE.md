# Sweep on a small phone

We started at release candidate 32d2417 with a fresh browser profile. All names, maps, accounts and responses were fictional. The web viewport was 320 × 568 CSS pixels with touch enabled. The iOS fixture hosts the production SwiftUI views in a 320 × 568 frame on an iPhone simulator, with the network portal replaced by a blank view. It also covers a larger phone, landscape and iPad.

## Ten findings, in order

| Rank | What a new user encounters | Result |
|---|---|---|
| 1 | Opening a room edit during cleaning hid both Stop and Pause. In Drive, Stop all scrolled 185 px above the screen. | Fixed. The original command row stays reachable in the editor and sticks while scrolling. It keeps the existing press and interrupt guards. |
| 2 | With no floor yet, a 314 px blank map pushed the setup button to y=812. A whole-home clean was visible before any navigation label. | Fixed. Clean makes room for setup until the map or coverage arrives. Setup now ends at y=548. |
| 3 | On the native welcome screen the only way forward came after three long explanations. | Fixed. Continue stays pinned below the scrolling tips. Before the fix, all four simulator welcome cases missed the button at first paint. |
| 4 | The sign-in button ended at y=668 and the preselected 30-day option was below the screen. Errors and the privacy summary were easy to miss. | Fixed. Sign-in ends at y=494, the disclosure at y=544, and the tested two-line error at y=550. |
| 5 | A 40-character Cube name made the picker 493 px wide, forcing horizontal scrolling or shrinking the page. | Fixed. Names wrap inside the 320 px layout. |
| 6 | The native offline map still offers “Open controls”. The user must infer that remote Stop may not reach the Cube. | Open. Explain when to use the physical button without blocking the web controls. |
| 7 | The verification form sends letters pasted into the numeric field, then clears them and shows a generic failure. | Open. State the 4–10 digit rule, validate before sending and focus the code field. |
| 8 | With no room catalog, Route offers an enabled picker containing only “Choose a room”. | Open. Disable it and direct the user to mapping setup. |
| 9 | The empty Rooms screen can warn “Map storage unavailable” when browser storage works and no floor has arrived yet. | Open. Distinguish missing data from failed storage. |
| 10 | Native cleaning history is inside a layers icon. Its VoiceOver label names history, but there is no visible clue. | Open. Give history a visible entry point. |

In the joined candidate the Today card waits below setup until the first map, and the connection doctor card opens below the command row. Neither may move Stop.

## Reproduce without hardware

With Node 24 and Python Playwright installed, run the following from the repository root. The normal browser suite also checks controls, press handling, the editor, route comparison, routine review, lane previews, start outcomes, history, settings and deletion. For the shortest viewport, run its checks with a 320 × 568 context. The two focused scripts include their own small-phone dimensions.

```sh
npm ci --ignore-scripts
npm test
python tests/first_use_login_browser.py
python tests/first_use_controls_browser.py
python tests/browser_checks.py
bash ios/check.sh
bash ios/layout-check.sh
```

The last two commands need Xcode. Simulator checks use light and dark appearance with standard and accessibility text. They do not exercise an actual sign-in, physical controls, VoiceOver speech or an installed App Store build.
