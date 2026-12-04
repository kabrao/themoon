# Copy the newest TheMoon backup from the server to this PC, so a backup survives
# even if the server itself is lost. Keeps the 10 newest copies.
#
#   powershell -ExecutionPolicy Bypass -File scripts\pull-backups.ps1
#
# To run it every day by itself (once, from the repo folder):
#   powershell -ExecutionPolicy Bypass -File scripts\pull-backups.ps1 -Schedule

param(
  [string]$Server = "root@77.216.190.79",
  [string]$Key = "$HOME\.ssh\themoon",
  [string]$Dest = "$HOME\TheMoon-backups",
  [int]$Keep = 10,
  [switch]$Schedule
)

$ErrorActionPreference = "Stop"

if ($Schedule) {
  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  # Daily at noon; if the PC was off then, it runs the next time it's on.
  $trigger = New-ScheduledTaskTrigger -Daily -At 12:00
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
  Register-ScheduledTask -TaskName "TheMoon backup copy" -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Write-Host "Scheduled: the newest TheMoon backup is copied to $Dest every day."
  exit 0
}

New-Item -ItemType Directory -Force $Dest | Out-Null
$log = Join-Path $Dest "pull-backups.log"

try {
  $newest = (& ssh -i $Key -o BatchMode=yes -o ConnectTimeout=20 $Server "ls -1t /root/themoon/backups/themoon-*.tar.gz 2>/dev/null | head -1").Trim()
  if (-not $newest) { throw "No backups found on the server." }
  $name = Split-Path $newest -Leaf
  $target = Join-Path $Dest $name
  if (Test-Path $target) {
    "$(Get-Date -Format s) already have $name" | Add-Content $log
  } else {
    & scp -q -i $Key -o BatchMode=yes "${Server}:$newest" "$target.part"
    if ($LASTEXITCODE -ne 0) { throw "Download failed (scp exit $LASTEXITCODE)." }
    Move-Item "$target.part" $target -Force
    "$(Get-Date -Format s) copied $name ($([math]::Round((Get-Item $target).Length / 1MB, 1)) MB)" | Add-Content $log
  }
  Get-ChildItem $Dest -Filter "themoon-*.tar.gz" | Sort-Object LastWriteTime -Descending | Select-Object -Skip $Keep | Remove-Item -Force
  Write-Host "Backups are in $Dest"
} catch {
  "$(Get-Date -Format s) ERROR $($_.Exception.Message)" | Add-Content $log
  throw
}
