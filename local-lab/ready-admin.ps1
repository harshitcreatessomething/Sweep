# The only part that needs an administrator. ready.ps1 -Run starts it and Windows asks first.
# It lets the hotspot, and nothing else, reach Node.js on this PC. When the test window ends, for
# whatever reason, it removes that again.
param([int]$ParentId, [string]$Node, [switch]$Hosts, [switch]$Restore)
$ErrorActionPreference = 'Stop'
$group = 'SweepLocalTest'; $address = '192.168.137.1'; $near = '192.168.137.0/24'
$file = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'
$open = '# Sweep Local test, start'; $end = '# Sweep Local test, end'
$bytes = [Text.Encoding]::GetEncoding(28591)
function Remove-All {
  Get-NetFirewallRule -Group $group -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  # Byte for byte, whatever else is in that file.
  $text = $bytes.GetString([IO.File]::ReadAllBytes($file))
  $clean = [regex]::Replace($text, '(\r?\n)?' + [regex]::Escape($open) + '[\s\S]*?' + [regex]::Escape($end), '')
  if ($clean -ne $text) { [IO.File]::WriteAllBytes($file, $bytes.GetBytes($clean)); Clear-DnsClientCache }
}
Remove-All
if ($Restore) { exit 0 }
$stop = Join-Path $PSScriptRoot 'ready-stop.tmp'
Remove-Item $stop -ErrorAction SilentlyContinue
try {
  if ($Hosts) {
    $names = @(& $Node (Join-Path (Split-Path $PSScriptRoot) 'local-server.cjs') '--names' | Where-Object { $_ -match '^[a-z0-9.-]+\.ecouser\.net$' })
    if (-not $names.Count) { throw 'No names' }
    [IO.File]::AppendAllText($file, "`r`n$open`r`n" + (($names | ForEach-Object { "$address $_" }) -join "`r`n") + "`r`n$end")
    Clear-DnsClientCache
  }
  $rule = @{ Group = $group; Direction = 'Inbound'; Action = 'Allow'; Program = $Node; LocalAddress = $address; RemoteAddress = $near }
  $null = New-NetFirewallRule @rule -DisplayName 'Sweep Local test, TCP' -Protocol TCP -LocalPort 443, 8883
  $null = New-NetFirewallRule @rule -DisplayName 'Sweep Local test, UDP' -Protocol UDP -LocalPort 53, 123
  while ((Get-Process -Id $ParentId -ErrorAction SilentlyContinue) -and -not (Test-Path $stop)) { Start-Sleep -Milliseconds 500 }
} finally { Remove-All }
