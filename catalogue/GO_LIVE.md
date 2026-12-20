# Putting the catalogue live

Rehearsed from start to finish on 2026-12-20 against a local copy of the old schema and the
old 276 tools. Every step can be run again if it stops halfway. Each one changes production,
so get the owner's approval first.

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

5. **Load the catalogue.** `npm run db:seed:catalogue` (4 seconds locally, longer over the
   network). Expect 1,045 tools loaded and 129 archived. Nothing is deleted.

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
