# Cleaning log privacy check

Reviewed 0cd3b76. Run `node --test review-log.cjs` on Node 24 with the project dependencies. Only synthetic summaries and loopback requests are used.

**One boundary check fails.** L5 starts an authorized owner log read one millisecond before expiry and finishes it one millisecond after. The response is HTTP 200 with one summary row. The session is still in memory. The check after the read in hosted.cjs around line 794 verifies session identity but omits the deadline. Recheck expiry and continued entitlement after the wait, before sending any rows. No guest access was demonstrated by this test.

**Four checks pass.** L1–L4 verify both log envelopes, exact summary fields, no-store caching, sanitized failures, owner-only reads, and sign-out during a delayed read. The viewer and controller both receive 403 without a second log fetch. IDs, image URLs, room names, paths and other mock metadata do not enter the owner response. The ordinary shared frame did not contain the synthetic Cube log. This test concerns the Cube log, separate from Sweep's own run history.
