param(
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $Root

function Load-EnvFile {
  param([string]$Path)
  if (-not (Test-Path $Path)) { throw "missing .env: $Path" }
  Get-Content $Path | ForEach-Object {
    $line = $_.Trim()
    if (-not $line -or $line.StartsWith('#')) { return }
    $idx = $line.IndexOf('=')
    if ($idx -lt 1) { return }
    $name = $line.Substring(0, $idx)
    $value = $line.Substring($idx + 1)
    if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    Set-Item -Path "Env:$name" -Value $value
  }
}

Load-EnvFile -Path (Join-Path $Root '.env')
$appConfig = Get-Content (Join-Path $Root 'config/app.config.json') -Raw | ConvertFrom-Json
$serviceName = if ($appConfig.serviceName) { $appConfig.serviceName } else { "mcp-shell-filesystem-hub-$($appConfig.machineId)" }
$taskName = if ($appConfig.serviceLabel) { $appConfig.serviceLabel } else { "com.local.$serviceName" }

if ($DryRun) {
  Write-Output "dry-run: would stop task $taskName"
  exit 0
}

schtasks.exe /End /TN $taskName | Out-Null
Write-Output "stopped task $taskName"
