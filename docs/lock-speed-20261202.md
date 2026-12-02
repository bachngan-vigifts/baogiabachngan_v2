# Lock speed measurement — 2026-12-02
Public Chromium measurements from GitHub-hosted Ubuntu runners, unthrottled network/CPU. Viewports 1440/390, fresh browser then same-context reload; this is not a Vietnam mobile-network measurement. Cloudflare edges observed: MSP and SEA. Browser cold does not mean CDN cold. Each page sampled once per viewport/cache state, observed for 10 seconds after load. No hosting changes.

Evidence:
- Home + LHC3249BLUCL: https://github.com/bachngan-vigifts/baogiabachngan_v2/actions/runs/46783963761
- Category + user-selected LHC4131 query URL: https://github.com/bachngan-vigifts/baogiabachngan_v2/actions/runs/46784449366
Both runs include JSON waterfalls and screenshots.

| Page | Fresh browser desktop load | Fresh browser mobile load | Main observation |
|---|---:|---:|---|
| Homepage | 2.03s | 1.56s | CDN HIT; LCP 2.21/1.70s; long-task durations total 854/712ms |
| Bình giữ nhiệt category | 0.95s | 0.80s | CDN HIT |
| LHC3249BLUCL | 4.77s | 1.22s | First desktop navigation CDN EXPIRED, TTFB 3.27s, cfOrigin 2.96s; reload HIT TTFB 0.033s |
| LHC4131 ?attribute_pa_mau-sac=nga | 1.45s | 1.39s | CDN HIT; background admin-ajax 0.93–1.96s across passes |

Product fresh-browser get_refreshed_fragments takes 1.19–1.76s. This background request is not the same as page-load time. No exact duplicate resource URLs or JS page errors observed in measured windows. Different analytics IDs are not by themselves proof of redundant tracking. Cross-origin transfer sizes can be zero due to Timing-Allow-Origin restrictions, so knownTransfer is incomplete.

Priorities:
1. Investigate origin response and cache-expiry behavior on product pages; one observed miss does not identify the slow plugin/query.
2. Trace admin-ajax action/initiator and why anonymous empty-cart product visits fetch fragments; preserve live cart correctness.
3. Profile homepage long tasks and reduce initial DOM/carousel/swatches/marketing work as appropriate; total >5k DOM elements and many images are evidence of complexity, not proof all are unnecessarily transferred.
4. Repeat with Vietnam connection and realistic mobile throttling before claiming user-experience targets.
