#!/bin/sh
# Copies the PostgreSQL 15 database that versions before PostgreSQL 18 kept
# into the PostgreSQL 18 database, once, before the backend starts.
#
# The `database-upgrade` service runs this in the postgres:15 image, with the
# old `postgres_data` volume mounted where that image keeps its data. A data
# folder only opens with the PostgreSQL major that wrote it, so the 18 server
# cannot read it: this script starts the 15 server on it, privately, dumps the
# database with the 15 pg_dump, and loads the dump into the 18 server over the
# Compose network in one transaction. A newer server always takes a dump from
# an older pg_dump.
#
# It changes nothing in the old volume: the 15 server only starts and stops on
# it, and nothing is deleted. That keeps the way back open: the previous
# release's Compose file mounts the same volume and starts as before.
#
# It does nothing, and exits 0, when
#   - the old volume holds no database (a new install, or one whose volume was
#     removed), or
#   - the PostgreSQL 18 database already holds tables (the copy was made on an
#     earlier start, or the instance started fresh on 18).
# It exits 1, and the backend does not start, when the copy fails or any table
# has a different number of rows in the copy; the 18 database is then left
# empty, and the next start tries again.
set -eu

OLD_DATA=/var/lib/postgresql/data
SOCKET_DIR=/tmp/database-upgrade
DUMP=/tmp/database-upgrade.sql
TARGET_HOST=${TARGET_HOST:-database}

log() { echo "database-upgrade: $*"; }

if [ -n "${POSTGRES_PASSWORD_FILE:-}" ]; then
  POSTGRES_PASSWORD=$(cat "$POSTGRES_PASSWORD_FILE")
fi
: "${POSTGRES_USER:?POSTGRES_USER is not set}"
: "${POSTGRES_DB:?POSTGRES_DB is not set}"
: "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD (or POSTGRES_PASSWORD_FILE) is not set}"
export PGPASSWORD="$POSTGRES_PASSWORD"

if [ ! -s "$OLD_DATA/PG_VERSION" ]; then
  log "no database from before PostgreSQL 18 to copy"
  exit 0
fi
old_version=$(cat "$OLD_DATA/PG_VERSION")
if [ "$old_version" != 15 ]; then
  log "the old volume holds a PostgreSQL $old_version database, and this copies only 15; nothing was changed"
  exit 1
fi

target() {
  psql -X -q -At -v ON_ERROR_STOP=1 -h "$TARGET_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"
}
source_db() {
  psql -X -q -At -v ON_ERROR_STOP=1 -h "$SOCKET_DIR" -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"
}

# The 18 server answers on the network only once its own first start is over.
tries=0
until target -c 'SELECT 1' >/dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -ge 90 ]; then
    log "the PostgreSQL 18 database at $TARGET_HOST did not answer within three minutes; nothing was copied"
    target -c 'SELECT 1' || true
    exit 1
  fi
  sleep 2
done

TABLES="SELECT quote_ident(schemaname) || '.' || quote_ident(tablename) FROM pg_tables
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1"

if [ -n "$(target -c "$TABLES")" ]; then
  log "the PostgreSQL 18 database already holds tables; nothing to copy"
  exit 0
fi

mkdir -p "$SOCKET_DIR"
chown postgres:postgres "$SOCKET_DIR"
stop_old() {
  su-exec postgres pg_ctl -D "$OLD_DATA" -m fast -w stop >/dev/null 2>&1 || true
  rm -f "$DUMP"
}
trap stop_old EXIT

log "copying the PostgreSQL 15 database into PostgreSQL 18; the old volume is kept as it is"
# No network listener: only this script reaches the old server.
su-exec postgres pg_ctl -D "$OLD_DATA" -w -t 300 -l /tmp/database-upgrade-15.log \
  -o "-c listen_addresses='' -c unix_socket_directories=$SOCKET_DIR" start >/dev/null || {
  log "the PostgreSQL 15 server did not start on the old volume; its log follows"
  cat /tmp/database-upgrade-15.log
  exit 1
}

pg_dump -h "$SOCKET_DIR" -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges -f "$DUMP"

# Checks that run at the end of the same transaction as the load: the copy
# must have every table, with the same number of rows, or it is rolled back.
# So the 18 database ends up either complete or empty, never in between, and
# an empty one is copied into again on the next start.
source_db >>"$DUMP" -c "
  WITH tables AS ($TABLES)
  SELECT format('DO \$check\$ BEGIN IF (SELECT count(*) FROM %s) <> %s THEN '
                'RAISE EXCEPTION ''database-upgrade: %% has a different number of rows in the copy'', %L; '
                'END IF; END \$check\$;',
                t, (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM ' || t, false, true, '')))[1]::text, t)
  FROM tables AS x(t)
  UNION ALL
  SELECT format('DO \$check\$ BEGIN IF (SELECT count(*) FROM pg_tables '
                'WHERE schemaname NOT IN (''pg_catalog'', ''information_schema'')) <> %s THEN '
                'RAISE EXCEPTION ''database-upgrade: the copy does not have the same tables''; END IF; END \$check\$;',
                count(*))
  FROM tables"
tables=$(source_db -c "SELECT count(*) FROM ($TABLES) AS x")

if ! target --single-transaction -f "$DUMP" >/dev/null; then
  log "the copy failed, so the PostgreSQL 18 database was left empty and the backend does not start; the old volume is unchanged"
  exit 1
fi

log "copied $tables tables into PostgreSQL 18, every one with the same number of rows; the PostgreSQL 15 volume is kept until you remove it"
