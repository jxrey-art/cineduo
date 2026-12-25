# Throwaway PostgreSQL with database/schema.sql (Debian/Ubuntu, run as root).
set -e
cd "$(dirname "$0")"
B=${PG_BIN:-/usr/lib/postgresql/16/bin}; D=/tmp/cdpg
[ -d $D ] && su postgres -c "$B/pg_ctl -D $D stop -m fast" >/dev/null 2>&1 || true
rm -rf $D; mkdir -p $D; chown postgres $D
su postgres -c "$B/initdb -D $D -A trust -E UTF8 --locale=C.UTF-8" >/dev/null
su postgres -c "$B/pg_ctl -D $D -o '-p 54329 -k /tmp' -l $D/log start" >/dev/null
P="psql -h /tmp -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "create database cineduo"
$P -d cineduo -f stubs.sql
# pg_cron is replaced by a stub; the gateway runs the cleanup on a timer
sed '/^create extension if not exists pg_cron;/d' ../../database/schema.sql > /tmp/schema.test.sql
$P -d cineduo -f /tmp/schema.test.sql >/dev/null 2>&1
