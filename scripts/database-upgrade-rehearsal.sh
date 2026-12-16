#!/bin/sh
# Rehearses the move from PostgreSQL 15 to 18 the way an existing install
# meets it: an old postgres_data volume holding the real schema (every Prisma
# migration, in order) and some rows, then `docker compose up` with this
# version's docker-compose.yml. Checks that database-upgrade copies every row,
# that a second start copies nothing, and that the old volume is left as it
# was. Needs Docker and nothing else; throws everything away at the end.
set -eu

cd "$(dirname "$0")/.."
PROJECT=cozyvtt-upgrade-rehearsal
OLD_VOLUME="${PROJECT}_postgres_data"
SEED_CONTAINER="${PROJECT}-seed"

DATABASE_PASSWORD="rehearsal-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
export DATABASE_PASSWORD
export DATABASE_USER=cozyvtt DATABASE_NAME=cozyvtt
export SESSION_SECRET=unused CORS_ORIGIN=http://localhost

compose() { docker compose -p "$PROJECT" -f docker-compose.yml "$@"; }
fail() { echo "rehearsal: $*" >&2; compose logs --no-color database database-upgrade >&2 || true; exit 1; }

cleanup() {
  docker rm -f "$SEED_CONTAINER" >/dev/null 2>&1 || true
  compose down -v --remove-orphans >/dev/null 2>&1 || true
  docker volume rm -f "$OLD_VOLUME" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

# The old volume, labelled as Compose labels its own so `up` adopts it.
docker volume create \
  --label com.docker.compose.project="$PROJECT" \
  --label com.docker.compose.volume=postgres_data \
  "$OLD_VOLUME" >/dev/null

echo "rehearsal: seeding a PostgreSQL 15 volume"
docker run -d --name "$SEED_CONTAINER" \
  -e POSTGRES_DB=cozyvtt -e POSTGRES_USER=cozyvtt -e POSTGRES_PASSWORD="$DATABASE_PASSWORD" \
  -v "$OLD_VOLUME":/var/lib/postgresql/data postgres:15-alpine >/dev/null
i=0
until docker exec "$SEED_CONTAINER" pg_isready -h 127.0.0.1 -U cozyvtt >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -lt 60 ] || fail "the PostgreSQL 15 seed server did not start"; sleep 1
done
seed() { docker exec -i "$SEED_CONTAINER" psql -X -q -v ON_ERROR_STOP=1 -U cozyvtt -d cozyvtt "$@"; }
for migration in backend/prisma/migrations/*/migration.sql; do
  seed < "$migration"
done
# Rows in tables of every kind of column the copy must keep, plus names that
# need quoting and a sequence moved past its rows.
seed <<'SQL'
CREATE TABLE rehearsal_rows (id serial PRIMARY KEY, label text NOT NULL, doc jsonb, at timestamptz DEFAULT now());
INSERT INTO rehearsal_rows (label, doc)
  SELECT 'row ' || g, jsonb_build_object('n', g, 'quote', 'it''s') FROM generate_series(1, 2500) g;
SELECT setval('rehearsal_rows_id_seq', 9000);
CREATE SCHEMA "Rehearsal Schema";
CREATE TABLE "Rehearsal Schema"."Mixed Case" (v text);
INSERT INTO "Rehearsal Schema"."Mixed Case" VALUES ('a'), ('b'), ('c');
SQL
counts_sql="SELECT string_agg(t, ',' ORDER BY t) FROM (
  SELECT format('%s=%s', schemaname || '.' || tablename,
    (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', schemaname, tablename), false, true, '')))[1]::text) AS t
  FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema')) s"
before=$(seed -At -c "$counts_sql")
docker rm -f "$SEED_CONTAINER" >/dev/null

echo "rehearsal: first start"
# The one-shot service runs attached, as the backend's dependency waits on it;
# `up --wait` naming it alone counts its exit as a failure.
upgrade() {
  compose up -d --wait --wait-timeout 180 database || fail "the database did not start"
  compose up --no-deps --force-recreate --no-log-prefix database-upgrade
  [ "$(docker inspect -f '{{.State.ExitCode}}' cozyvtt-database-upgrade)" = 0 ] \
    || fail "database-upgrade did not exit with 0"
}
upgrade
compose logs --no-color database-upgrade | grep -q 'every one with the same number of rows' \
  || fail "database-upgrade did not report a copy"

target() { compose exec -T database psql -X -q -v ON_ERROR_STOP=1 -U cozyvtt -d cozyvtt "$@"; }
[ "$(target -At -c 'SHOW server_version_num' | cut -c1-2)" = 18 ] || fail "the database is not PostgreSQL 18"
after=$(target -At -c "$counts_sql")
[ "$before" = "$after" ] || fail "row counts differ: before $before, after $after"
[ "$(target -At -c "SELECT nextval('rehearsal_rows_id_seq')")" = 9001 ] || fail "the sequence was not kept"
[ "$(target -At -c "SELECT doc->>'quote' FROM rehearsal_rows WHERE id = 7")" = "it's" ] || fail "the jsonb rows changed"

echo "rehearsal: second start"
upgrade
compose logs --no-color database-upgrade | grep -q 'nothing to copy' || fail "the second start did not skip the copy"
[ "$(target -At -c "$counts_sql")" = "$before" ] || fail "the second start changed the data"

version=$(docker run --rm -v "$OLD_VOLUME":/old:ro --entrypoint cat postgres:15-alpine /old/PG_VERSION)
[ "$version" = 15 ] || fail "the old volume no longer holds PostgreSQL 15 data"

echo "rehearsal: passed: $(echo "$before" | tr ',' '\n' | wc -l | tr -d ' ') tables copied with the same rows; second start skipped; old volume kept"
