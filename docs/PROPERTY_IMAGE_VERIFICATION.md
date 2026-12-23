# Property image and mobile verification

## Release follow-up

The app now has a staged upload client for all property and PG photo forms. An additive SQL migration registers the private bucket, scoped upload tickets, and a service-only transactional commit. A separate enforcement and rollback pair lets staging verify the new client before restricting legacy direct writes. The isolated SQL test applies all three files and verifies private staging, rejected cross-account and direct final writes, a trusted commit, a replay rejection, and policy rollback. No project SQL or bucket settings were changed.

The genuine HEIC test fixture and padded 5, 10, and 15 MiB versions decoded in the local Node worker. Padding uses a valid ISO-BMFF free box and preserves the original HEVC pixels. These tests exercise payload and decode handling. Real high-resolution iPhone files and transfer through the deployed Storage and Functions stack still need staging verification. The Next upload-route file trace includes the HEIC decoder and libheif WASM assets.

Generated images are in `outputs/property-watermark-samples`. The 600 px landscape, portrait and square outputs were visually inspected. Each shows the complete line of white text on the dark bottom strip. There was no reference image in the follow-up attachment.

| Shape | Main | Medium | Thumbnail |
| --- | --- | --- | --- |
| Landscape | `landscape-display-1600x758.webp` | `landscape-card-900x426.webp` | `landscape-thumbnail-600x284.webp` |
| Portrait | `portrait-display-647x863.webp` | `portrait-card-647x863.webp` | `portrait-thumbnail-600x800.webp` |
| Square | `square-display-863x863.webp` | `square-card-863x863.webp` | `square-thumbnail-600x600.webp` |

The Sale and Rent heading and PG hero now stream ahead of the listing queries. Public property and PG classification queries run concurrently. Listing cards sign one cover per property and deduplicate fallback keys. Detail pages retain the full gallery. Slow listing requests report separate timings for PostgREST property rows, PG classification, and media hydration and signing. The public header's anonymous session probe returns 204 with no-store; other callers still receive 401 when they require authentication.

The earlier local 7-second Sale registrations were not reproduced consistently on the previous build. Three repeated local baseline captures gave 2.32, 2.60, and 1.73 seconds, but the first two identified a `SPAN` and did not transfer listing images. Use the recorded listing state to distinguish populated results from loading or empty states when comparing follow-up runs.

In the updated local Chrome runs before the final Lighthouse-driven visual fixes, the Sale heading measured 2.75 s and 2.01 s with three listing cards present. The 1.48 s run had no cards and is not a populated-result comparison. Sale logs showed only three returned records, while the property row query took 0.71–2.06 s in the sampled slow requests, PG classification sometimes took 3.39 s, and media hydration took about 0.40–0.97 s. The sampled data supports upstream request latency and previously sequential work as bottlenecks. The mobile Sale cards were below the fold, so eager photo loading would compete with its text LCP.

| Route | Previous local median LCP | Updated local median LCP before final visual fixes | Updated median transfer |
| --- | ---: | ---: | ---: |
| Home | 2.09 s | 3.62 s | 557 KB |
| Sale | 2.32 s | 2.01 s | 551 KB |
| Rent | 2.66 s | 1.39 s | 469 KB |
| PG | 1.70 s | 1.72 s | 520 KB |
| Property detail | 1.64 s | 2.25 s | 664 KB |

These medians use the same loopback origin and throttled Chrome profile. Changes in returned content limit comparability for Sale and Rent. PG returned its public empty state and this sample does not represent a populated PG directory. In all 15 updated captures, there were no failed HTTP responses, JavaScript console errors, broken rendered images, or horizontal overflow. Maximum CLS was 0.022.

The local authenticated endpoints still use private no-store responses. The anonymous profile probe returns 204 with no-store, and the protected default returns 401. A logged-out photo ticket request returned 401. Fingerprinted Next chunks and a versioned hero image returned `public, max-age=31536000, immutable`. The sitemap, robots response, known property detail and filtered Sale and Rent listings returned 200. The missing slug returned the existing streamed not-found/noindex fallback.

Lighthouse 13.9.1 still failed with `NO_NAVSTART` on the system Chrome 159. The isolated Chrome for Testing headless shell 145.0.7632.117 produced a valid trace. Its first populated local Sale run, before the audit fixes, scored 89 performance and 90 accessibility, with 3.27 s LCP, 2.15 s Speed Index, 198 ms TBT, 0.024 CLS, 601 KB transferred and 73 KB estimated image savings. The audit flagged contrast for terracotta buttons and metadata, the privacy panel partially covering WhatsApp, invalid labels on decorative social placeholders, and accessible card link names omitting visible badges. The fixes darken the affected action and text colors, reserve space for the floating controls, remove prohibited labels, and include the visible badges in the accessible link names. The first homepage and PG hero image has mutually exclusive AVIF/mobile and WebP/desktop preload hints. The mobile home trace requested only the AVIF hero. Its approximately 75 ms resource load and 971 ms element render delay point to rendering and main-thread work as the next bottleneck.

### Repeated Lighthouse results

Local production build, Lighthouse mobile simulation, cold browser profiles. Home, Sale, and PG are medians of three valid runs. Rent and detail are single spot checks. These captures include the responsive preload and first accessibility fixes and precede the final label, contrast and checkbox pass. Byte values use decimal KB.

| Route | Performance | LCP | Speed Index | TBT | CLS | Total / image KB | Estimated image savings |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | 78 | 2.98 s | 2.35 s | 658 ms | 0.000 | 653 / 222 | 73 KB |
| Sale | 90 | 1.28 s | 2.39 s | 339 ms | 0.024 | 637 / 201 | 73 KB |
| Rent | 80 | 3.51 s | 4.15 s | 365 ms | 0.000 | 503 / 64 | 0 KB |
| PG | 89 | 2.63 s | 2.02 s | 363 ms | 0.000 | 555 / 84 | 0 KB |
| Property detail | 78 | 4.24 s | 1.80 s | 342 ms | 0.000 | 697 / 235 | 164 KB |

Sale met the local performance, LCP, Speed Index, and transfer targets in the median. All three traces loaded three listing photos and identified the heading as LCP. The slowest Sale run measured 3.51 s LCP. Home, PG, Rent, and detail still missed at least one target in these measurements. Verify populated data, authenticated uploads and role workflows, and comparable production-region Lighthouse medians on Vercel Preview before release. No Preview environment or staging role accounts were supplied.

### Final verification

- The final Turbopack production build passed, including TypeScript and 67 generated static pages. The final full test run passed **293 of 293** with PGlite configured and zero skipped tests.
- After the final accessibility fixes, fresh accessibility-only Lighthouse checks scored **100** on Home, Sale, PG and the sampled detail route. The earlier Rent check also scored 100. Automated scores cover the sampled public pages and do not replace a manual accessibility audit.
- Chrome keyboard checks confirmed the homepage search field does not change slides when arrow keys are used, the carousel tab moves focus with the arrow key, and the gallery opens with Enter and restores focus on Escape. No console or HTTP failures were recorded in the successful public keyboard captures.
- The processor accepted locally generated PNG inputs of 5,252,883, 10,487,120, and 15,595,294 bytes. It rejected a larger PNG beyond the 15 MiB cap. The upstream genuine HEIC fixture also decoded successfully in the three padded container sizes. These were processor tests, distinct from an authenticated hosted upload.
- The release SQL files, Preview validation steps, policy rollback order, backfill test commands, and Cloudflare settings are in the [pipeline runbook](PROPERTY_IMAGE_PIPELINE.md). No production records, storage objects, policies, deployment or DNS settings were changed.

The remaining sections document the first implementation's historical measurements and checks.

## Findings and implementation

- The deployed homepage network capture showed a 1.26 MB PNG logo rendered at 54 CSS pixels. The replacement is a 4.1 KB WebP sized for 3× displays, with a separate 3.8 KB favicon. Social metadata retains the original image URL.
- Chrome identified the homepage and PG hero images as their LCP elements. The first homepage hero fell from 109.1 KB to 34.9 KB for mobile AVIF and 51.0 KB for mobile WebP. Responsive HTML sources let the browser select one image. PG now renders only the active slide.
- Gallery navigation previously reused the display variant. It now uses thumbnail URLs. Mobile listing cards select thumbnails where available. Legacy records still resolve through their original object key, and the gallery and card frames preserve the bottom watermark.
- The old upload implementation cropped and enlarged all inputs and restricted decoding to JPEG, PNG, and WebP. The revised processor emits aspect-ratio-preserving 1600 px display, 900 px card, and 600 px thumbnail WebP files. It applies orientation, strips private metadata, and embeds the watermark and a processing marker. The route now inserts the completed upload batch in one database statement.
- The NRI process illustration fell from 1,095,064 bytes to 58,560 bytes. Originals remain available for rollback.

## Mobile lab observations

One run of the same throttled Chrome profile on the existing public deployment and the updated local production build. The two origins, network paths, and server response times differ. Transfer is counted for completed responses in a nine-second observation window. Values are decimal KB.

| Route | LCP, deployed → local | Total KB | Image KB | Script KB | Requests |
| --- | ---: | ---: | ---: | ---: | ---: |
| Home | 4.24 → 3.36 s | 587 → 521 | 216 → 94 | 191 → 201 | 52 → 51 |
| Sale | 3.08 → 7.07 s | 514 → 547 | 139 → 113 | 197 → 210 | 49 → 49 |
| Rent | 3.79 → 2.48 s | 402 → 464 | 29 → 27 | 196 → 210 | 50 → 50 |
| PG | 4.04 → 3.89 s | 761 → 469 | 404 → 48 | 197 → 213 | 54 → 52 |
| Property detail | 2.50 → 1.52 s | 785 → 658 | 388 → 198 | 200 → 211 | 58 → 59 |

All sampled mobile pages showed CLS of 0. The local tablet and desktop captures showed a maximum CLS of 0 and 0.007 respectively. Chrome reported no JavaScript exceptions, broken rendered images, or horizontal overflow at any sampled size. The only recorded HTTP error was the existing guest `401` from the public header's session check. The Sale LCP element was a heading in the first mobile run. Compare matched runs on Preview and examine server response and streamed content timing. The listing data path still scans matching records before applying the visible page slice.

The supplied PageSpeed baseline was 74 performance, 5.0 s LCP, 8.3 s Speed Index, 2,883 KiB transferred, and 1,929 KiB estimated image savings. Lighthouse aborted in this environment with `NO_NAVSTART`. Its deployed homepage capture included network requests but did not yield a valid score or timing comparison. Performance score, Speed Index, TBT, estimated image savings, and field INP remain unverified.

Two extra local mobile Sale runs measured 7.12 s and 2.58 s LCP. The 2.58 s run had a different LCP element and captured no listing images, so it does not establish acceptable listing performance. Three separate local HTTP checks returned initial bytes in 38–47 ms and completed in 0.70–1.16 s. A separate route check confirmed Sale and Rent returned detail links and PG reached its empty listing state. Confirm Sale streaming, data availability, and the PG detail workflow with populated staging data.

## Verification and release gates

- Production Turbopack build passed with 67 generated static pages. The sandbox could not create the Windows junctions, so the successful build ran with approved permissions. TypeScript, ESLint, and Git whitespace checks passed.
- Full suite ran 290 tests with 289 passing and one optional database test skipped. A separate configured PGlite run passed that database test and its companion test. The genuine upstream HEIC test decoded the fixture and verified WebP output with embedded watermark pixels. Production Vercel HEIC behavior and an independent HEIF fixture still need verification.
- HTTP smoke checks confirmed the public routes and property detail return 200 with canonical metadata, and sitemap and robots routes return 200. Cache inspection confirmed a one-year immutable header for a versioned hero asset and private, no-store headers for the dashboard, admin, login, and registration responses.
- Before production, verify real owner, agent, PG, and admin uploads, create/edit/publish, rollback and failure recovery against staging. Verify search, gallery controls, accessibility, contact submission, and navigation interactively. Exact visual watermark matching requires the reference image, which was absent from the supplied text attachment.
- The original run used multipart and inline HEIC decoding. The release follow-up above replaces the primary upload path with private staging, prepares the separate direct-write cutover, and adds a timed decode worker.
- No production data, objects, migrations, deployments, DNS, or CDN configuration were changed. See the [runbook](PROPERTY_IMAGE_PIPELINE.md) for credentials by name, backfill commands, Preview validation, deployment, and rollback.

## File inventory

- New processing support and tooling. `types/heic-decode.d.ts`, `tests/fixtures/iphone-sample.heic`, `scripts/backfill-property-images.ts`, `scripts/generate-mobile-heroes.mjs`, `scripts/measure-mobile-pages.mjs`, and `src/components/hero-photo.tsx`.
- New assets. Versioned mobile WebP and AVIF for six homepage and three PG slides, a WebP NRI illustration, a WebP header logo, and a 48 px PNG favicon.
- Modified upload and delivery. `app/api/properties/[id]/media/route.ts`, property and PG owner and admin photo forms, `src/lib/images/property-image.ts`, `src/lib/images/media-variant.ts`, the property and PG public hydration modules, `src/types/property.ts`, the property card and gallery, the hero sliders, site header, root layout, global styles, and the PG listing/detail and NRI pages.
- Modified configuration and tests. `next.config.ts`, `package.json`, `pnpm-lock.yaml`, the image processor tests, and existing source-contract tests updated for the new image behavior.
