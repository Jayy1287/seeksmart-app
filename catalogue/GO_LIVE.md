# Putting the catalogue live

**Done on 2026-12-20, except the logos (step 6).** Kept as the record, and as the way to
publish later updates (steps 1, 5 and 7). Each step changes production, so get the owner's
approval first.

The order matters. Vercel builds `main` as soon as it is pushed, and the new code reads
columns the live database does not have yet. So the new columns go in before the push, and
the rest of the database changes after it.

`.env` points at production. Use Node 20 and run everything from the repo root.

1. **Back up.** Needs `pg_dump` 17 or newer. `tmp/` is git-ignored.

   ```sh
   set -a; source .env; set +a
   pg_dump "$DIRECT_URL" --schema=public -Fc -f tmp/before-catalogue-v3.dump
   pg_restore --list tmp/before-catalogue-v3.dump | grep -c "TABLE DATA"
   ```

2. **Add the new columns and table.** Nothing existing changes; the live site keeps working.

   ```sh
   M=20261219180000_add_catalogue_v3_fields
   npx prisma db execute --file prisma/migrations/$M/migration.sql --url "$DIRECT_URL"
   npx prisma migrate resolve --applied $M
   ```

3. **Deploy.** Merge the branch into `main`, push, and wait for Vercel to finish. Then run
   `SMOKE_BASE_URL=https://www.seeksmart.in npm run test:smoke`. The site now runs the new
   code with the old tools.

4. **Finish the database changes.** `npx prisma migrate deploy` clears the invented fit
   scores and derives each tool's top fit.

5. **Load the catalogue.** The plain loader needs hours over a slow link, so load a local
   copy and send the result in one transaction. It takes about a minute. Run it without
   `--commit` first: that does everything and rolls back.

   ```sh
   createdb seeksmart_publish
   export TARGET_URL="$DIRECT_URL" LOCAL_URL=postgresql://localhost/seeksmart_publish
   bash scripts/publish-catalogue.sh
   bash scripts/publish-catalogue.sh --commit
   ```

   Expect 1,045 tools published and 129 archived. No tool is deleted, and users, likes and
   audits are not touched. Later catalogue updates go out the same way.

   For a later update, run `node scripts/catalogue.mjs diff` first: it lists what the publish
   will change since the commit in `catalogue/PUBLISHED.json`, and warns about deleted tool
   files that have no rejected record (the loader would leave those live). The script refuses
   to publish uncommitted or invalid files, and after `--commit` records the new commit in
   `PUBLISHED.json`; commit that file.

6. **Logos, in this order.** Upload first, or the pages link to files that are not there.
   Needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, which are not in `.env`.

   ```sh
   node scripts/upload-tool-media.mjs
   node scripts/sync-tool-media.mjs --all
   ```

   Until this is done, tools without a logo show their initials.

7. **Clear the cache.** Redeploy on Vercel, or call `POST /api/admin/revalidate` as an admin.
   Then repeat the smoke test and look at `/tools`, `/discover` and one new tool.

## Going back

- **Code:** promote the previous deployment in Vercel. The old code was tested on the changed
  database with the new catalogue loaded, and its pages load.
- **Data:** restore `tmp/before-catalogue-v3.dump`. Sign-ups, likes and audits made after the
  backup would be lost, so export those first.
