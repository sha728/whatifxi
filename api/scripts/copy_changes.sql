-- Writes the psql scripts that copy_db.ps1 runs, from the local tables' own columns and
-- keys, so there is nothing here to keep in step with the schema.
--   psql -At -v tables="players,venues,..." -v part=pull|diff|put|tidy|del -v records=0|1 -f copy_changes.sql
-- pull: run on the target. Its rows to files in /tmp/copy: a plain read, no space needed.
-- diff: run locally. Compares those files with the local tables and writes, per table,
--       the rows to put and the keys to delete.
-- put:  run on the target, for one batch of a table's rows (/tmp/copy/batch).
-- tidy: run on the target after a table, so the space of replaced rows is used again.
-- del:  run on the target, one table at a time.
-- Decimals that differ only past the 5th digit count as the same: the build adds them up
-- in a different order each time, which would otherwise make every row look changed.
-- records=1: rows where only estimates moved count as the same too. Those columns (Impact,
-- Wins added, expected outcomes) come from models fitted on every match, so each new match
-- nudges them for nearly every player, by a little. A row that is sent carries them all.
WITH wanted AS (
    SELECT name, n, 'public.' || quote_ident(name) AS live, 'copy_old.' || quote_ident(name) AS old
    FROM unnest(string_to_array(:'tables', ',')) WITH ORDINALITY AS t(name, n)
), cols AS (
    SELECT w.name, string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) AS list,
           string_agg(format('%1$s = excluded.%1$s', quote_ident(a.attname)), ', ' ORDER BY a.attnum) AS sets,
           string_agg(CASE WHEN :'records' = '1' AND a.atttypid = 'float8'::regtype
                    AND a.attname ~ '^(l?exp_|x_|wpa_|impact_|runs_saved$)' THEN 'true'
               WHEN a.atttypid = 'float8'::regtype
               THEN format('(o.%1$s = l.%1$s OR abs(o.%1$s - l.%1$s) <= 1e-5 * abs(l.%1$s) OR (o.%1$s IS NULL AND l.%1$s IS NULL))', quote_ident(a.attname))
               ELSE format('o.%1$s IS NOT DISTINCT FROM l.%1$s', quote_ident(a.attname)) END, ' AND ' ORDER BY a.attnum) AS same
    FROM wanted w JOIN pg_attribute a ON a.attrelid = w.live::regclass AND a.attnum > 0 AND NOT a.attisdropped
    GROUP BY w.name
), keys AS (
    SELECT w.name, string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) AS list,
           string_agg(format('o.%1$s = l.%1$s', quote_ident(a.attname)), ' AND ' ORDER BY a.attnum) AS same
    FROM wanted w
    JOIN pg_index i ON i.indrelid = w.live::regclass AND i.indisprimary
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
    GROUP BY w.name
), steps AS (
    SELECT 'pull' AS part, w.n, format('\copy %s (%s) TO ''/tmp/copy/old_%s''', w.live, c.list, w.name) AS line
    FROM wanted w JOIN cols c USING (name)
    UNION ALL
    SELECT 'diff', w.n, format(E'CREATE UNLOGGED TABLE %1$s (LIKE %2$s INCLUDING INDEXES);\n\\copy %1$s (%3$s) FROM ''/tmp/copy/old_%4$s''\nANALYZE %1$s;\n'
                               '\\copy (SELECT %3$s FROM %2$s l WHERE NOT EXISTS (SELECT FROM %1$s o WHERE %5$s AND %6$s)) TO ''/tmp/copy/put_%4$s''\n'
                               '\\copy (SELECT %7$s FROM %1$s o WHERE NOT EXISTS (SELECT FROM %2$s l WHERE %5$s)) TO ''/tmp/copy/del_%4$s''\nDROP TABLE %1$s;',
                               w.old, w.live, c.list, w.name, k.same, c.same, k.list)
    FROM wanted w JOIN cols c USING (name) JOIN keys k USING (name)
    UNION ALL
    SELECT 'put', w.n, format(E'BEGIN;\nCREATE TEMP TABLE sent (LIKE %1$s) ON COMMIT DROP;\n\\copy sent (%2$s) FROM ''/tmp/copy/batch''\n'
                              'INSERT INTO %1$s (%2$s) SELECT %2$s FROM sent ON CONFLICT (%4$s) DO UPDATE SET %5$s;\nCOMMIT;',
                              w.live, c.list, w.name, k.list, c.sets)
    FROM wanted w JOIN cols c USING (name) JOIN keys k USING (name)
    UNION ALL
    SELECT 'tidy', w.n, format('VACUUM ANALYZE %s;', w.live) FROM wanted w
    UNION ALL
    SELECT 'del', w.n, format(E'BEGIN;\nCREATE TEMP TABLE gone ON COMMIT DROP AS SELECT %2$s FROM %1$s LIMIT 0;\n\\copy gone (%2$s) FROM ''/tmp/copy/del_%3$s''\n'
                              'DELETE FROM %1$s o USING gone l WHERE %4$s;\nCOMMIT;',
                              w.live, k.list, w.name, k.same)
    FROM wanted w JOIN keys k USING (name)
)
SELECT line FROM steps WHERE part = :'part' ORDER BY n;
