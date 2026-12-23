# Property image pipeline runbook

## Architecture and compatibility

All owner, agent, PG and administrator photo forms call `POST /api/properties/:id/media` with small JSON prepare and finish requests. The Node.js route verifies the session, verified email, property, and role on both requests. The browser sends each original directly to the private `property-upload-staging` Supabase bucket using its own access token. The exact server-generated path is writable for 15 minutes by that actor. Browser progress shows the transfer and processing phases. Up to 15 MiB can travel directly to Storage without crossing the Vercel Functions body limit. Test the Supabase project's global limit and use stable connectivity for these standard single-request uploads. [Supabase standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads)

The processor validates JPEG, PNG, WebP and HEIC/HEIF signatures and decoded pixels; applies EXIF orientation; rejects multi-page, corrupt, oversized and over-40-megapixel inputs; strips source metadata; and emits independently generated WebP variants. Display, card and thumbnail variants have maximum widths of 1600, 900 and 600 pixels. They retain their source aspect ratio and are never enlarged.

Each output receives the required bottom watermark and a minimal XMP processing marker. The public processor rejects marked inputs and asks for the original. The backfill has a separate trusted-provenance path. HEIC/HEIF decoding uses a Node worker with a hard termination timer, pixel checks before extraction, and a small JavaScript heap limit. The fixture is the [upstream single-image HEIC](https://github.com/catdad-experiments/heic-decode/blob/master/scripts/images.js).

Finalization checks ticket, actor, property, and context, then acquires a 90-second lease. It bounds the downloaded bytes to the original declared size and stores only server-generated WebP variants under a new key per attempt. The service-only database function locks the property, rechecks permissions and the six-photo cap, runs the existing insert triggers, and commits the media row and completion marker together. Repeated finalization of a completed ticket returns success for the original media ID. Known failures remove new attempt objects. Ambiguous commits preserve files for reconciliation. Existing media still uses the existing variants and `storage_path`; the migration adds a separate staging bucket and ticket table.

The maintenance cron removes completed or abandoned temporary objects after a one-hour grace period past ticket expiry. Configure `CRON_SECRET` and verify the existing Vercel cron is enabled. On Preview, invoke the protected maintenance endpoint manually against staging only. If the process is terminated during final-object writes, reconcile any unmatched attempt objects separately after confirming that no media row references them. The compatibility multipart path is capped at 4,000,000 bytes and continues to use the old permissions until cutover. The restrictive policy cutover then blocks final-bucket writes and image-row insert/update by authenticated or anonymous clients. Existing reads, deletion authorization and the server media-management function remain in place. [Vercel request limits](https://vercel.com/docs/functions/limitations#request-body-size)

## Backfill safety

The utility preserves originals and `storage_path`. It verifies the uploaded bytes and records the previous `variants` in a JSONL checkpoint before changing database references. A conditional update protects concurrent edits. An indeterminate database response keeps the generated objects for reconciliation.

Legacy records without a watermark marker are deliberately classified as uncertain and skipped. After visual review, process only explicitly approved IDs with `--ids` and `--allow-unmarked`; this prevents blindly applying a second watermark.

The dry-run byte projection is a heuristic for served image sizes. Keeping originals and adding variants increases stored bytes until a separate retention decision is made. Use the verified output sizes from an approved sample before projecting costs for the full collection.

The commands below load `.env.local` when it exists. The environment must contain server-side `SUPABASE_SERVICE_ROLE_KEY` and `NEXT_PUBLIC_SUPABASE_URL`; never place either value on the command line or commit them.

```powershell
# 1. Dry run (read-only; default mode)
pnpm images:backfill

# 2. Approved test batch (replace IDs after reviewing uncertain watermark cases)
pnpm images:backfill -- --execute --ids=<media-uuid-1>,<media-uuid-2> --allow-unmarked --limit=2 --concurrency=1

# 3. Full backfill of records that already have reliable watermark metadata
pnpm images:backfill -- --execute --limit=10000 --concurrency=2

# 4. Resume items logged as failed
pnpm images:backfill -- --execute --resume-failed --concurrency=1

# 5. Verify stored variants (read-only)
pnpm images:backfill -- --verify --limit=10000

# 6. Roll back database references for one exact batch (objects remain preserved)
pnpm images:backfill -- --rollback --batch-id=<batch-id-from-checkpoint>
```

Do not run `--execute` against production until a dry run, visual legacy-watermark review, database backup and preview deployment have been approved.

For an isolated staging test from a fresh shell, use a staging-only environment file and an explicit checkpoint:

```powershell
node --env-file=.env.staging.local --import tsx scripts/backfill-property-images.ts --limit=2
node --env-file=.env.staging.local --import tsx scripts/backfill-property-images.ts --execute --ids=REPLACE_WITH_REVIEWED_ID --allow-unmarked --limit=1 --batch-id=staging-photo-test --checkpoint=outputs/staging-photo-test.jsonl
node --env-file=.env.staging.local --import tsx scripts/backfill-property-images.ts --verify --ids=REPLACE_WITH_REVIEWED_ID --limit=1
node --env-file=.env.staging.local --import tsx scripts/backfill-property-images.ts --rollback --batch-id=staging-photo-test --checkpoint=outputs/staging-photo-test.jsonl
```

Choose a staging source inspected as unwatermarked. The verify command now checks stored format, byte count and recorded dimensions for each variant.

## Deployment sequence

1. In staging Supabase **SQL Editor**, run `supabase/migrations/202612210001_private_property_uploads.sql`. Verify the bucket is private and the project-wide file limit is at least 15 MiB. Keep the existing policies active initially.
2. In Vercel **Settings → Environment Variables**, scope the staging `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `CRON_SECRET` to Preview. Set `NEXT_PUBLIC_SITE_URL` to the approved preview origin as needed by the auth configuration. Add that origin to staging Supabase **Authentication → URL Configuration**. The service key and cron secret are server-only. No new app variable or Vercel large-body opt-in is required.
3. With approval, push the branch to the connected Vercel project. Open the generated deployment under **Deployments → Preview** and check that it uses staging data. Test owner, agent, PG, admin, and super admin permissions, quotas, multi-photo progress, 5/10/15 MiB files, genuine device HEIC, retry, replace/delete, publish, public links, and legacy media. Verify cron cleanup with intentionally abandoned staging uploads.
4. In staging SQL Editor, run `supabase/cutovers/20261221_enforce_property_image_processing.sql`. Repeat the positive flows and verify that direct authenticated final-object and image-row writes fail. Check Lighthouse and the five mobile routes with populated staging data.
5. After production approval, back up `property_media` and record current storage policy definitions. Apply only the additive migration to production. Deploy the tested application. Verify uploads while old writes still work, then run the enforcement SQL in a separate approved change. Require stale dashboard tabs to reload when validating the cutover. Keep all existing images in place.
6. Run read-only production verification, compare production performance and logs, and schedule any approved legacy backfill separately. Do not run the full backfill as part of deployment.

If upload acceptance fails after cutover, run `supabase/cutovers/20261221_rollback_property_image_enforcement.sql` first, then roll back to the previous Vercel deployment. Leave the additive tables, bucket, completed media, and files in place. Continue cron cleanup while the new application is available, or use an approved cleanup plan for the temporary bucket. Backfill reference rollback is separate and uses the command above.

## Git and preview handoff

Review the working tree before staging. The following pathspecs cover this change set. Run the push only after approval because a connected Vercel project may create a preview automatically.

```powershell
git switch -c codex/property-image-performance
git add -- app src public/images public/ongole-property-logo-162-v1.webp public/ongole-property-icon-48-v1.png tests types supabase/cutovers supabase/migrations/202612210001_private_property_uploads.sql next.config.ts package.json pnpm-lock.yaml scripts/backfill-property-images.ts scripts/generate-mobile-heroes.mjs scripts/measure-mobile-pages.mjs scripts/sample-property-watermarks.ts docs/PROPERTY_IMAGE_PIPELINE.md docs/PROPERTY_IMAGE_VERIFICATION.md
git diff --cached --check
git diff --cached --stat
git commit -m "Optimize property image processing and mobile delivery"
git push -u origin codex/property-image-performance
```

In the existing Vercel project, open the branch's Preview deployment and use its HTTPS URL for the regression checks. Configure preview Supabase credentials against a staging project using the existing variable names, including `NEXT_PUBLIC_SUPABASE_ANON_KEY` for authentication. After approval, deploy the tested commit with the project's normal production workflow. Use the previous deployment in Vercel's Deployments page for application rollback, then verify the public listing and sign-in flows.

## Repeat the browser checks

Set `CHROME_PATH` to the local Chrome executable, then run `node scripts/measure-mobile-pages.mjs <base-url> <published-property-path> outputs/mobile-report.json`. The harness captures LCP and its element, session-window CLS, HTTP failures, image and script transfer, and request counts on the five public routes. It uses a 390 × 844 viewport at 2× DPR, 4× CPU throttling and a 150 ms / 1.6 Mbps download profile. Transfer counts cover completed responses in a nine-second window and can undercount long-running responses. Compare multiple cold runs on the same host for acceptance.

Chrome measurements are lab observations. For Lighthouse performance score, Speed Index, TBT and estimated image-delivery savings, run full Lighthouse on the Vercel Preview and again on the approved deployment. Inspect field INP separately once sufficient real-user data is available.

If the installed Chrome returns `NO_NAVSTART`, use the validated isolated shell. The QA download stays outside the deployed application:

```powershell
npm exec --yes --package=@puppeteer/browsers -- browsers install chrome-headless-shell@145.0.7632.117 --path outputs/chrome-qa
$env:CHROME_PATH=(Resolve-Path -LiteralPath 'outputs/chrome-qa/chrome-headless-shell/win64-145.0.7632.117/chrome-headless-shell-win64/chrome-headless-shell.exe').Path
npm exec --yes --package=lighthouse@13.9.1 -- lighthouse http://127.0.0.1:4183/properties-for-sale --only-categories=performance,accessibility --chrome-flags='--disable-gpu' --output=json --output-path=outputs/lighthouse-sale.json
```

Use Node 22.19 or newer for this Lighthouse version. Audit each route three times in sequence with cold browser profiles and the same base URL. Keep raw reports private where signed media URLs are present.

## Cloudflare with Vercel

The [Vercel reverse-proxy guidance](https://vercel.com/docs/security/reverse-proxy) recommends connecting visitors directly to Vercel. Compare Vercel **Settings → Domains** with Cloudflare **DNS → Records** and confirm an origin certificate before changing any existing proxy status. Preserve verification, MX, SPF, DKIM and DMARC records. For an approved proxied setup, select **SSL/TLS → Overview → Full (strict)**. In **Caching → Cache Rules**, use path-specific rules and keep HTML and authenticated responses at origin defaults:

- `/_next/static/*`: cache eligible, edge TTL one year (filenames are fingerprinted).
- `/images/*-mobile-v1.avif` and `/images/*-mobile-v1.webp`: honor the immutable origin cache headers.
- `/api/*`, `/dashboard/*`, `/admin/*` and `/auth/*`: bypass cache. Supabase signed media stays on its own origin with its query string intact.

Vercel and Supabase already provide CDNs. Add Cloudflare only after testing cookies, redirects, ISR/revalidation, signed storage URLs and SSL in preview. DNS, nameserver and live cache-rule changes require explicit production approval.
