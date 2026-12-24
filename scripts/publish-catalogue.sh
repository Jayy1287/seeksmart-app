#!/bin/bash
# Publishes the catalogue to a distant database in one transaction.
#
# The plain loader makes about ten round trips per tool, which takes hours over a slow
# link and leaves the site half updated meanwhile. This loads into a local copy of the
# target instead, then sends the finished rows. It either all arrives or nothing changes.
# Only catalogue tables are written; users, likes and audits are never touched.
#
#   TARGET_URL=postgresql://...  LOCAL_URL=postgresql://localhost/scratch \
#     bash scripts/publish-catalogue.sh            # rehearse: rolls back at the end
#   ... bash scripts/publish-catalogue.sh --commit # for real, then records catalogue/PUBLISHED.json
#
# LOCAL_URL must name an existing, empty local database. Needs PostgreSQL 17 client tools.
set -euo pipefail
: "${TARGET_URL:?}" "${LOCAL_URL:?}"
case "$LOCAL_URL" in *localhost*|*127.0.0.1*) ;; *) echo "LOCAL_URL must be local"; exit 1;; esac
end=ROLLBACK; [ "${1:-}" = "--commit" ] && end=COMMIT

# Publish only valid, committed files, so catalogue/PUBLISHED.json can name the exact
# commit that is live and `node scripts/catalogue.mjs diff` stays truthful.
node scripts/catalogue.mjs check
if [ "$end" = COMMIT ] && [ -n "$(git status --porcelain -- catalogue/tools catalogue/rejected catalogue/slices catalogue/taxonomy.json)" ]; then
  echo "Commit the catalogue files before publishing for real."; exit 1
fi
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

# Parents before children. Rows here are added or updated, never deleted.
records="categories industries business_functions use_cases opportunities tools"
# Links between records: replaced as a whole.
links="tool_use_cases tool_industries tool_alternatives industry_opportunities opportunity_use_cases"

tables=(); for t in $records $links; do tables+=(-t "public.$t"); done
pg_dump "$TARGET_URL" --schema=public --no-owner --no-acl --schema-only -Fc -f "$work/schema"
pg_dump "$TARGET_URL" --no-owner --no-acl --data-only -Fc "${tables[@]}" -f "$work/data"
psql "$LOCAL_URL" -qc 'DROP SCHEMA IF EXISTS public CASCADE'
pg_restore --no-owner --no-acl --exit-on-error -d "$LOCAL_URL" "$work/schema"
pg_restore --no-owner --no-acl --exit-on-error -d "$LOCAL_URL" "$work/data"
DATABASE_URL="$LOCAL_URL" DIRECT_URL="$LOCAL_URL" npx tsx prisma/seed-catalogue.ts

sql="$work/publish.sql"
echo "BEGIN; SET LOCAL statement_timeout = '5min'; SET LOCAL lock_timeout = '20s';" > "$sql"
for t in $records $links; do
  cols=$(psql "$LOCAL_URL" -Atc "select string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='$t'")
  psql "$LOCAL_URL" -qc "\\copy (select $cols from public.$t) to '$work/$t.tsv'"
  echo "CREATE TEMP TABLE new_$t (LIKE public.$t) ON COMMIT DROP;" >> "$sql"
  echo "\\copy new_$t ($cols) from '$work/$t.tsv'" >> "$sql"
done
for t in $records; do
  cols=$(psql "$LOCAL_URL" -Atc "select string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='$t'")
  sets=$(psql "$LOCAL_URL" -Atc "select string_agg(format('%1\$I=excluded.%1\$I', column_name), ',') from information_schema.columns where table_schema='public' and table_name='$t' and column_name not in ('id','created_at')")
  echo "INSERT INTO public.$t ($cols) SELECT $cols FROM new_$t ON CONFLICT (id) DO UPDATE SET $sets;" >> "$sql"
done
for t in $links; do
  cols=$(psql "$LOCAL_URL" -Atc "select string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='$t'")
  echo "DELETE FROM public.$t; INSERT INTO public.$t ($cols) SELECT $cols FROM new_$t;" >> "$sql"
done
echo "SELECT status, count(*) FROM public.tools GROUP BY 1;" >> "$sql"
echo "$end;" >> "$sql"
psql "$TARGET_URL" -v ON_ERROR_STOP=1 -At -f "$sql"
echo "Finished with $end."
if [ "$end" = COMMIT ]; then
  node scripts/catalogue.mjs published
  echo "Commit catalogue/PUBLISHED.json so later diffs start from this publish."
fi
