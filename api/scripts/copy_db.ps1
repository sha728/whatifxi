# Copy your local What If XI player data (players, stats, venues, legends) to a hosted
# Postgres, e.g. Aiven:
#   .\api\scripts\copy_db.ps1                  # asks for the connection string (hidden)
#   .\api\scripts\copy_db.ps1 -Target "postgresql://user:pass@host/db?sslmode=require"
#   .\api\scripts\copy_db.ps1 -Ssh ubuntu@<server-ip>   # our own server (deploy/), over SSH
# Runs pg_dump/psql inside the local Postgres container, so nothing else needs
# installing.
#
# By default only the player-data tables are touched, and only the rows that differ are
# sent (copy_changes.sql). The comparing happens here, not on the target, and each table
# goes over in small batches with a pause between them. Aiven's free plan has 1 GB of
# storage, which also holds the database's log of recent writes: writing too much too
# fast fills it, and Aiven then makes the database read-only for a few minutes, which
# stops people saving drafts and auctions (2026-12-22). A dropped connection or a
# read-only spell is waited out and the step repeated; stopping half-way is safe too, as the
# next run sends whatever is still different. data_coverage goes last: when it changes,
# the API drops the answers it remembers. The app's own tables (drafts, challenges,
# auctions, seasons, the daily leaderboard) on the target are left alone, so refreshing
# the data never wipes what people have played.
#   -Replace  drops and rebuilds the player tables: needed once after their columns change
#   -Fresh    copies the whole database (app tables empty), for setting up a new target
#   -Pause    seconds between batches (default 10)
#   -RecordsOnly  leave rows where only estimates moved (see copy_changes.sql): a few
#             thousand rows after a day's matches, not a few hundred thousand
# -Ssh always rebuilds them.
param([string]$Target, [string]$Ssh, [string]$Key, [switch]$Replace, [switch]$Fresh, [switch]$RecordsOnly, [int]$Pause = 10)

# No -Target: ask for it (input hidden, never echoed), so nothing secret is typed on
# the command line or kept in the shell history.
if (-not $Target -and -not $Ssh) {
    $secure = Read-Host "Paste the database connection string (Ctrl+V), then press Enter" -AsSecureString
    $Target = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}
# Accept what consoles copy around the address too (psql '...', quotes, spaces).
if ($Ssh) { }
elseif ($Target -match "postgres(ql)?://[^\s'`"]+") { $Target = $Matches[0] }
else { throw "That isn't a connection string: got $($Target.Length) characters with no postgresql:// in them. Copy it again and retry." }

$container = "gully11-postgres-1"
# Tables the pipeline loads (api/db/schema/players.sql); everything else belongs to the app.
$playerTables = @("players", "player_format_stats", "player_season_stats", "player_phase_stats",
                  "player_phase_form", "player_dismissals", "player_wicket_kinds", "player_venue_stats", "player_teams",
                  "player_opening", "player_matchups", "player_h2h", "player_splits", "player_portraits", "venues", "venue_format_stats",
                  "legends", "data_coverage")

if (-not ($Ssh -or $Replace -or $Fresh)) {
    # players and venues first (the others point at them), data_coverage last.
    $middle = $playerTables | Where-Object { $_ -notin "players", "venues", "data_coverage" }
    $order = @("players", "venues") + $middle + "data_coverage"
    $batchRows = 4000

    # The psql script for one part of the job (see copy_changes.sql).
    function New-CopyScript([string]$Part, [string[]]$Tables) {
        docker exec $container psql -U gully11 -d gully11 -v ON_ERROR_STOP=1 -q -At -v "tables=$($Tables -join ',')" -v "part=$Part" -v "records=$([int][bool]$RecordsOnly)" -f /tmp/copy/copy_changes.sql -o "/tmp/copy/$Part.sql"
        if ($LASTEXITCODE -ne 0) { throw "preparing the copy failed" }
    }
    # Runs a script on the target. Every script is safe to repeat.
    function Invoke-OnTarget([string]$Part, [string]$What) {
        $refused = 0
        foreach ($try in 1..20) {
            docker exec $container psql "$Target" -v ON_ERROR_STOP=1 -q -f "/tmp/copy/$Part.sql"
            if ($LASTEXITCODE -eq 0) { return }
            # 3 is an error in the script itself. Unless the target is read-only just now,
            # waiting won't cure that.
            if ($LASTEXITCODE -eq 3) {
                $readOnly = docker exec $container psql "$Target" -At -c "SHOW default_transaction_read_only"
                if ($readOnly -eq "off") { $refused++ }
                if ($refused -ge 2) { break }
            }
            if ($try -lt 20) {
                Write-Host "  $What was interrupted; trying again in 30 seconds ($try of 19)..."
                Start-Sleep -Seconds 30
            }
        }
        throw "$What kept failing. What was already sent is fine to keep: run this again to send the rest. If it says a column or table doesn't exist, run it with -Replace."
    }
    function Get-Rows([string]$File) { [int](docker exec $container sh -c "wc -l < /tmp/copy/$File") }

    docker exec $container sh -c "rm -rf /tmp/copy && mkdir /tmp/copy"
    if ($LASTEXITCODE -ne 0) { throw "couldn't reach the local database container; is Docker running?" }
    docker cp -q (Join-Path $PSScriptRoot "copy_changes.sql") "${container}:/tmp/copy/copy_changes.sql"
    try {
        Write-Host "The target now (size, read-only, running since):"
        docker exec $container psql "$Target" -At -c "SELECT pg_size_pretty(pg_database_size(current_database())), current_setting('default_transaction_read_only'), pg_postmaster_start_time()"
        if ($LASTEXITCODE -ne 0) { throw "couldn't connect to the target" }

        Write-Host "Reading what it has..."
        New-CopyScript "pull" $order
        Invoke-OnTarget "pull" "Reading"

        Write-Host "Comparing with the local data..."
        New-CopyScript "diff" $order
        # One snapshot, so what is sent is one consistent picture.
        docker exec $container psql -U gully11 -d gully11 -v ON_ERROR_STOP=1 -q -c "SET client_min_messages = error" -c "DROP SCHEMA IF EXISTS copy_old CASCADE" -c "CREATE SCHEMA copy_old"
        docker exec -e "PGOPTIONS=-c default_transaction_isolation=repeatable\ read" $container psql -U gully11 -d gully11 -v ON_ERROR_STOP=1 -q -1 -f /tmp/copy/diff.sql
        if ($LASTEXITCODE -ne 0) { throw "comparing failed" }

        Write-Host "Sending what changed, slowly on purpose (the site keeps working; allow 10 to 15 minutes)..."
        foreach ($table in $order) {
            if ($table -eq "data_coverage") {
                # Before the coverage: rows that are gone, children before players and venues.
                foreach ($old in ($middle + "players" + "venues")) {
                    $rows = Get-Rows "del_$old"
                    if ($rows -eq 0) { continue }
                    New-CopyScript "del" $old
                    Invoke-OnTarget "del" "Removing from $old"
                    Write-Host "  ${old}: $rows removed"
                }
            }
            $rows = Get-Rows "put_$table"
            if ($rows -eq 0) { continue }
            New-CopyScript "put" $table
            # COPY's text format is one line per row, so the file can be cut by lines.
            $batches = docker exec $container sh -c "cd /tmp/copy && split -l $batchRows -a 4 put_$table part_ && ls part_*"
            foreach ($batch in $batches) {
                docker exec $container mv "/tmp/copy/$batch" /tmp/copy/batch
                Invoke-OnTarget "put" "Sending $table"
                if ($rows -ge $batchRows) { Start-Sleep -Seconds $Pause }
            }
            New-CopyScript "tidy" $table
            Invoke-OnTarget "tidy" "Tidying $table"
            Write-Host "  ${table}: $rows new or changed"
        }
    } finally {
        docker exec $container rm -rf /tmp/copy
        docker exec $container psql -U gully11 -d gully11 -q -c "SET client_min_messages = error" -c "DROP SCHEMA IF EXISTS copy_old CASCADE"
    }
    Write-Host "Done. Newest match per format on the target:"
    docker exec $container psql "$Target" -At -c "SELECT format || '  ' || last_date FROM data_coverage ORDER BY 1"
    return
}

if ($Fresh) {
    $appTables = docker exec $container psql -U gully11 -d gully11 -At -c "SELECT tablename FROM pg_tables WHERE schemaname = 'public'" |
        Where-Object { $_ -and ($playerTables -notcontains $_) }
    $select = $appTables | ForEach-Object { "--exclude-table-data=$_" }
    Write-Host "Dumping the whole local database (app tables empty)..."
} else {
    $select = $playerTables | ForEach-Object { "--table=$_" }
    Write-Host "Dumping the local player data ($($playerTables.Count) tables; app tables on the target are kept)..."
}
docker exec $container pg_dump -U gully11 -d gully11 --no-owner --no-privileges --clean --if-exists @select -f /tmp/gully11.sql
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }

if ($Ssh) {
    # Our own server: its database only listens inside Docker, so send the dump over
    # SSH and load it there with the server's own psql, as one transaction.
    $sshArgs = @("-o", "StrictHostKeyChecking=accept-new")
    if ($Key) { $sshArgs += @("-i", $Key) }
    $local = Join-Path $env:TEMP "whatifxi-copy.sql"
    docker cp "${container}:/tmp/gully11.sql" $local
    docker exec $container rm /tmp/gully11.sql
    Write-Host "Sending it to $Ssh..."
    scp @sshArgs $local "${Ssh}:/tmp/whatifxi-copy.sql"
    if ($LASTEXITCODE -ne 0) { Remove-Item $local; throw "copying the dump to the server failed" }
    Remove-Item $local
    Write-Host "Loading it on the server (this replaces those tables there)..."
    $remote = "cd ~/whatifxi/deploy && sudo docker compose exec -T postgres psql -U whatifxi -d whatifxi -v ON_ERROR_STOP=1 -q -1 < /tmp/whatifxi-copy.sql; s=`$?; rm -f /tmp/whatifxi-copy.sql; exit `$s"
    ssh @sshArgs $Ssh $remote
    if ($LASTEXITCODE -ne 0) { throw "loading on the server failed (nothing was changed: it runs as one transaction)" }
    Write-Host "Done. Player rows on the server:"
    ssh @sshArgs $Ssh "cd ~/whatifxi/deploy && sudo docker compose exec -T postgres psql -U whatifxi -d whatifxi -At -c 'SELECT count(*) FROM players'"
    exit 0
}

Write-Host "Loading it into the target (this replaces those tables there)..."
docker exec $container psql "$Target" -v ON_ERROR_STOP=1 -q -1 -f /tmp/gully11.sql
if ($LASTEXITCODE -ne 0) { throw "loading into the target failed (nothing was changed: it runs as one transaction)" }
docker exec $container rm /tmp/gully11.sql

Write-Host "Done. Player rows on the target:"
docker exec $container psql "$Target" -At -c "SELECT count(*) FROM players"
