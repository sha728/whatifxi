# Refresh the What If XI player data from Cricsheet.
#
#   .\scripts\refresh-data.ps1             # everything, on this PC only
#   .\scripts\refresh-data.ps1 -Nightly    # bring the live site up to date (what the schedule runs)
#   .\scripts\refresh-data.ps1 -SaveLink   # once: save the live database's address, encrypted
#   .\scripts\refresh-data.ps1 -Register   # run -Nightly every day at 06:00 (Windows Task Scheduler)
#   .\scripts\refresh-data.ps1 -Unregister
#
# Steps (each must succeed before the next, so a half-done refresh never reaches a database):
#   download -> parse -> names (Wikidata) -> build -> styles (Wikipedia) -> build -> spotcheck -> load
# Names and styles cover players new since the last refresh; build runs again after
# styles because the build reads them.
#
# -Nightly stops within seconds if Cricsheet has nothing new. Once a week it does
# everything; on other nights it skips names and styles, which take several minutes, and
# sends only rows whose records changed, not ones where just an estimate like Impact moved
# a little because it's fitted again on every match. After loading the local database it compares
# it with the live one, refuses to go on if matches or players seem to have gone missing,
# and sends only the rows that changed (api\scripts\copy_db.ps1). If the PC was off at 06:00,
# it runs when the PC is next on. It won't send from a branch whose pipeline differs from main.
#   -Target <address>   send there instead of to the live site, for trying it out
#   -Pause <seconds>    between batches (see copy_db.ps1)
#
# Needs Docker Desktop running (local Postgres) and WIKIMEDIA_CONTACT in .env.
# Each run that does something writes a log to pipeline\data\refresh-logs\, and
# last-nightly.txt there says how the latest nightly run ended, even when there was nothing
# new. A scheduled run that fails also shows a Windows notification.
param([switch]$Register, [switch]$Unregister, [switch]$SaveLink, [switch]$Nightly, [string]$Target, [int]$Pause = 10)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$taskName = "Gully XI data refresh"
$dataDir = Join-Path $repo "pipeline\data"
$linkFile = Join-Path $dataDir "live-link.txt"         # encrypted; only this Windows user can read it
$container = "gully11-postgres-1"
$cricsheet = "https://cricsheet.org/downloads/all_json.zip"

if ($SaveLink) {
    $secure = Read-Host "Paste the live database's connection string (Ctrl+V), then press Enter" -AsSecureString
    $text = [Net.NetworkCredential]::new("", $secure).Password
    if ($text -notmatch "postgres(ql)?://[^\s'`"]+") {
        throw "That isn't a connection string: got $($text.Length) characters with no postgresql:// in them. Copy it again and retry."
    }
    New-Item -ItemType Directory -Force $dataDir | Out-Null
    ConvertTo-SecureString $Matches[0] -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $linkFile -Encoding ascii
    Write-Output "Saved, encrypted for your Windows account, in $linkFile."
    return
}

if ($Unregister) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Output "Removed the scheduled task '$taskName'."
    return
}
if ($Register) {
    if (-not (Test-Path $linkFile)) { throw "Save the live database's address first: .\scripts\refresh-data.ps1 -SaveLink" }
    # conhost --headless: no window at all. -WindowStyle Hidden still leaves a minimised one
    # where Windows Terminal is the default, and closing that stops the run half-way.
    $action = New-ScheduledTaskAction -Execute "conhost.exe" `
        -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Nightly" -WorkingDirectory $repo
    $trigger = New-ScheduledTaskTrigger -Daily -At 6am
    # Run as soon as possible after a missed start (PC off at 06:00), only on mains power is not required.
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings `
        -Description "Brings the What If XI database and live site up to date from Cricsheet (scripts\refresh-data.ps1 -Nightly)." -Force | Out-Null
    Write-Output "Scheduled '$taskName': every day at 06:00, or as soon as the PC is on after that."
    return
}

# One refresh at a time. Windows lets go of the lock if a run is killed.
$lock = [Threading.Mutex]::new($false, "whatifxi-data-refresh")
try { $mine = $lock.WaitOne(0) } catch [Threading.AbandonedMutexException] { $mine = $true }
if (-not $mine) { Write-Output "Another refresh is already running."; exit 1 }

# What the last completed nightly run used: Cricsheet's file date, where it was sent, and
# when names and styles were last done.
$stateFile = Join-Path $dataDir "nightly-state.json"
$state = if (Test-Path $stateFile) { Get-Content $stateFile -Raw | ConvertFrom-Json } else { [pscustomobject]@{ file = ""; to = ""; weekly = "2000-01-01" } }
$to = if ($Target) { "trial" } else { "live" }
$weekly = -not $Nightly -or ((Get-Date) - [datetime]$state.weekly).TotalDays -ge 7

$logDir = Join-Path $dataDir "refresh-logs"
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir ("refresh-{0:yyyy-MM-dd_HHmm}.log" -f (Get-Date))

function Write-Log([string]$msg) {
    $line = "{0:HH:mm:ss}  {1}" -f (Get-Date), $msg
    Write-Output $line
    Add-Content -Path $log -Value $line -Encoding utf8
}

function Set-Last([string]$msg) {
    if ($Nightly) { Set-Content (Join-Path $logDir "last-nightly.txt") ("{0:yyyy-MM-dd HH:mm}  {1}" -f (Get-Date), $msg) -Encoding utf8 }
}

function Stop-Refresh([string]$msg) {
    Write-Log "FAILED: $msg"
    Set-Last "FAILED: $msg"
    if ($Nightly -and -not $Target) {
        # Nobody is watching a scheduled run, so say it on the screen too.
        try {
            Add-Type -AssemblyName System.Windows.Forms, System.Drawing
            $tip = [Windows.Forms.NotifyIcon]::new()
            $tip.Icon = [Drawing.SystemIcons]::Warning
            $tip.Visible = $true
            $tip.ShowBalloonTip(20000, "What If XI: data update failed", "$msg", "Warning")
            Start-Sleep -Seconds 20
            $tip.Dispose()
        } catch { }
    }
    exit 1
}

function Invoke-Step([string]$name, [string[]]$pipelineArgs) {
    Write-Log "== $name"
    $t0 = Get-Date
    Push-Location (Join-Path $repo "pipeline")
    try {
        # uv writes progress to stderr; keep it in the log without treating it as a failure.
        $ErrorActionPreference = "Continue"
        & uv run gully-pipeline @pipelineArgs 2>&1 | ForEach-Object { Add-Content -Path $log -Value "    $_" -Encoding utf8 }
        $code = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    if ($code -ne 0) {
        Stop-Refresh "$name (exit $code). Nothing after this step ran; see $log"
    }
    Write-Log ("   done in {0:N0}s" -f ((Get-Date) - $t0).TotalSeconds)
}

Set-Last "Started. If this is still here an hour later, the run was cut off."
if ($Nightly) {
    if (-not $Target) {
        if (-not (Test-Path $linkFile)) { Stop-Refresh "The live database's address isn't saved. Run: .\scripts\refresh-data.ps1 -SaveLink" }
        try { $Target = [Net.NetworkCredential]::new("", (Get-Content $linkFile | ConvertTo-SecureString)).Password }
        catch { Stop-Refresh "The saved address can't be read. Save it again: .\scripts\refresh-data.ps1 -SaveLink" }
    }
    # Cricsheet says when its file last changed: nothing new, nothing to do. Just after the PC
    # wakes the network may not be up yet, so keep trying for five minutes.
    [Net.ServicePointManager]::SecurityProtocol = "Tls12"
    foreach ($try in 1..10) {
        try {
            $fileDate = (Invoke-WebRequest $cricsheet -Method Head -UseBasicParsing -TimeoutSec 60 `
                -UserAgent "gully11-pipeline/0.1 (+https://github.com/sha728/whatifxi)").Headers["Last-Modified"]
            break
        } catch { $why = $_.Exception.Message; Start-Sleep -Seconds 30 }
    }
    if (-not $fileDate) { Stop-Refresh "Cricsheet didn't answer: $why" }
    if ($state.file -eq $fileDate -and $state.to -eq $to) {
        $msg = "Nothing new: Cricsheet's file is still the one from $fileDate."
        Set-Last $msg
        Write-Output $msg
        exit 0
    }
}

Write-Log "What If XI data refresh (log: $log)"
if ($Nightly) { Write-Log "Cricsheet's file is from $fileDate; sending to: $to" }

if ($to -eq "live" -and $Nightly) {
    # The schedule runs whatever branch is checked out. Figures worked out by code that
    # isn't on main yet mustn't reach the site.
    $ErrorActionPreference = "Continue"
    git -C $repo fetch -q origin main *> $null
    git -C $repo diff --quiet origin/main -- pipeline/src api/db/schema api/scripts/copy_db.ps1 api/scripts/copy_changes.sql *> $null
    $same = $LASTEXITCODE -eq 0
    $ErrorActionPreference = "Stop"
    if (-not $same) { Stop-Refresh "The data code in $repo isn't the same as on main, so nothing was sent. Update that folder to main and it will run." }
}

# Local Postgres must be up for the final load; check before spending time on the rest.
# Docker Desktop takes a while after the PC starts, so a scheduled run waits for it.
$ErrorActionPreference = "Continue"
foreach ($try in 1..$(if ($Nightly) { 30 } else { 1 })) {
    docker info *> $null
    $dockerUp = $LASTEXITCODE -eq 0
    if ($dockerUp) { break }
    if ($Nightly) { Start-Sleep -Seconds 30 }
}
$ErrorActionPreference = "Stop"
if (-not $dockerUp) {
    Stop-Refresh "Docker isn't running, so the local database can't be loaded. Start Docker Desktop and run this again."
}
# Windows PowerShell treats anything a program writes to stderr (docker prints status
# there) as an error under "Stop", so native commands run under "Continue" and are
# judged by their exit code instead.
$ErrorActionPreference = "Continue"
Push-Location $repo
docker compose up -d postgres *> $null
Pop-Location
$before = (docker exec $container psql -U gully11 -d gully11 -At -c "SELECT count(*) FROM players" 2>$null)

Invoke-Step "download (Cricsheet)" @("download", "--dataset", "all")
Invoke-Step "parse" @("parse", "--dataset", "all")
if ($weekly) {
    Invoke-Step "names (Wikidata)" @("names")
    Invoke-Step "build" @("build", "--dataset", "all")
    Invoke-Step "styles (Wikipedia)" @("styles")
}
Invoke-Step "build$(if ($weekly) { ' again (with styles)' })" @("build", "--dataset", "all")
Invoke-Step "check known players against the raw files" @("spotcheck")
Invoke-Step "load into local Postgres" @("load")

$after = (docker exec $container psql -U gully11 -d gully11 -At -c "SELECT count(*) FROM players" 2>$null)
Write-Log "Players in the local database: $before -> $after"
if (-not $Nightly) {
    Write-Log "Done. To update the live site, run: .\api\scripts\copy_db.ps1"
    exit 0
}

# What each side has: matches and newest match per format, and how many players.
$sum = "SELECT format, matches, last_date FROM data_coverage UNION ALL SELECT 'players', count(*), NULL FROM players ORDER BY 1"
function Get-Summary([string[]]$db) {
    $out = @{}
    docker exec $container psql @db -At -F "|" -c $sum 2>$null | ForEach-Object {
        $f = "$_".Split("|"); $out[$f[0]] = @{ n = [int]$f[1]; last = $f[2] }
    }
    $out
}
$here = Get-Summary @("-U", "gully11", "-d", "gully11")
$there = @{}
foreach ($try in 1..10) {
    $there = Get-Summary @($Target)
    if ($there.Count) { break }
    Start-Sleep -Seconds 30
}
if (-not $there.Count) { Stop-Refresh "Couldn't read the $to database. Nothing was sent." }
foreach ($k in ($there.Keys | Sort-Object)) {
    $a = $there[$k]; $b = $here[$k]
    # Cricsheet takes back the odd match, but never one in a hundred, and time only goes forward.
    if (-not $b -or $b.n -lt 0.99 * $a.n -or $b.last -lt $a.last) {
        Stop-Refresh "The new data looks wrong for ${k}: $($a.n) up to $($a.last) before, $($b.n) up to $($b.last) now. Nothing was sent."
    }
    if ($b.n -ne $a.n -or $b.last -ne $a.last) { Write-Log ("  {0,-10} {1,6} -> {2,6}   newest {3} -> {4}" -f $k, $a.n, $b.n, $a.last, $b.last) }
}

Write-Log "== send what changed ($to$(if ($weekly) { ', estimates too: once a week' }))"
$t0 = Get-Date
try {
    & (Join-Path $repo "api\scripts\copy_db.ps1") -Target $Target -Pause $Pause -RecordsOnly:(-not $weekly) *>&1 | ForEach-Object { Write-Log "    $_" }
} catch { Stop-Refresh "sending: $($_.Exception.Message)" }
Write-Log ("   done in {0:N0}s" -f ((Get-Date) - $t0).TotalSeconds)

$state = [pscustomobject]@{ file = $fileDate; to = $to; weekly = $(if ($weekly) { (Get-Date).ToString("s") } else { $state.weekly }) }
$state | ConvertTo-Json | Set-Content $stateFile -Encoding ascii
Write-Log "Done. The $to database is up to date."
Set-Last "Done. The $to database is up to date; log: $log"
