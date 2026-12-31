# Six-hour hosted rehearsal

## Candidate result

On `ae86e19`, Node v24.24.0 on Linux x64 completed six simulated hours in 74.5 seconds. Peak RSS was **327.52 MB out of 512 MB**. Hourly RSS peaks rose by 60.57 MB from hour 1 to hour 6. In the separate retention run, the heap settled near 23 MB after garbage collection. This workload did not show a growing retained heap or establish an application leak.

| Hour | Reads | Saves | Requests | Peak RSS MB | Peak heap MB | Loop p99 ms | Loop max ms | Retained heap MB, second run |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 927 | 227 | 1,154 | 266.95 | 95.50 | 97.85 | 353.89 | 25.83 |
| 2 | 905 | 225 | 1,130 | 304.57 | 110.68 | 86.38 | 248.51 | 22.49 |
| 3 | 881 | 222 | 1,103 | 309.15 | 120.66 | 47.15 | 137.10 | 23.05 |
| 4 | 881 | 222 | 1,103 | 322.76 | 146.52 | 109.38 | 595.59 | 22.84 |
| 5 | 905 | 225 | 1,130 | 325.26 | 147.78 | 44.79 | 161.74 | 23.31 |
| 6 | 881 | 222 | 1,103 | 327.52 | 151.53 | 105.38 | 302.25 | 22.94 |

All 40 runs completed. The first history entry was marked partial because the initial idle reading preceded the floor opening. The test supplied 7,200 positions, answered 12,960 polls, and decrypted 120 correctly addressed, localized notices at the simulated push service. It checks delivery to the service only. Across 5,380 reads and 1,343 saves there were no erases or failed responses. The local database used 0.07 MB. The largest encrypted value was 6,408 bytes.

| Daily projection at four repetitions | Amount | Free limit | Share |
| --- | ---: | ---: | ---: |
| Worker requests | 26,892 | 100,000 | 26.89% |
| D1 rows read, estimated budget | 53,784 | 5,000,000 | 1.08% |
| D1 rows written, estimated budget | 10,744 | 100,000 | 10.74% |

The busiest hour used 1,154 Worker requests. Even at that rate for 24 hours, this household would use 27,696 requests. The projection covers this household and map only.

## With settings, schedules and zones

The larger page of 31 December, 7:40, ran the same six hours. Without a heap limit on a computer with 8 GB, collection starts late and the peak was 411 MB. With `node --max-old-space-size=256 endurance-test.cjs`, close to what Node chooses by itself in a 512 MB container, the peak stayed flat at 299 MB, and 302 MB with a limit of 160. The number of cloud requests did not change, because the new panels read only when the owner opens them.

## Reproduce

Run the rehearsal separately from the fast checks, in a fresh Node 24 process. It runs locally and does not need credentials.

```sh
npm ci --ignore-scripts
node endurance-test.cjs
node --expose-gc endurance-test.cjs
```

The first run measures peak use with normal garbage collection. The second run repeats the day with a forced collection after each simulated hour to look for retained objects. Compare the retained heap after the six replay slots and 30 history entries have filled. Run without concurrent builds when comparing timing between revisions.

## Workload

- An owner invites a controller and a viewer. Each person signs in with a distinct synthetic account, selects the same Cube, enables notices, and cycles through all six languages by saving a new notice preference each hour. Each browser fixture polls the real edge and host over loopback every five seconds. The test checks the title and recipient of every delivered notice.
- One synthetic Cube on a two-room floor reports a position every three seconds, including the time spent docked. Each of 40 cycles consists of one minute on the dock and eight minutes cleaning. Each account's recorder must read all 160 moving positions per run. No movement command is sent.
- The simulated clock drives the actual status timer, recorder and storage timestamps. The shipped archive client, Worker and schema run against local in-memory SQLite. The test checks each encrypted floor, history and replay count and fails on unsuccessful archive requests. The first hour includes setup. All six hours are on the same UTC day.

## Reading the output

The hourly figures use decimal MB sampled after each round of page reads. The final process peak uses the operating system's high-water mark. Both include the synthetic clients, test code, local database and push service in the same process. The test compares the process peak against 512 MB. It also measures the real Node event loop at 10 ms resolution and reports the 99th percentile and maximum in milliseconds. Accelerated work and local scheduling affect those values. They cannot predict the delay of a physical Cube or a deployed service.

Each read, save or erase sent to the Worker counts as one request. The test compares four repetitions of this six-hour workload with the [Workers Free allowance](https://developers.cloudflare.com/workers/platform/limits/) of 100,000 requests per day. An account's other Workers also consume this allowance. The local test cannot measure the hosted Worker's 10 ms CPU allowance.

For [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/), allow 5 million rows read and 100,000 rows written per day. The current Worker uses indexed lookups by floor key. The rehearsal budgets one index row and one table row per lookup and per changed row, including for missing keys. It verifies actual changes with SQLite. Only D1 can report billable rows. The [storage limits](https://developers.cloudflare.com/d1/platform/limits/) are 500 MB per free database, 5 GB per account and 2 MB per row. The test measures the local database and checks Sweep's tighter 1,900,000-byte value cap. The scenario omits other homes, day-boundary recovery copies, retries, outages and unrelated traffic.
