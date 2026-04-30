param(
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $Root

function Get-JsonConfig {
  $path = Join-Path $Root 'config/app.config.json'
  if (-not (Test-Path $path)) { throw "missing config/app.config.json" }
  return Get-Content $path -Raw | ConvertFrom-Json
}

$config = Get-JsonConfig
$serviceName = if ($config.serviceName) { $config.serviceName } else { "mcp-shell-filesystem-hub-$($config.machineId)" }
$taskName = if ($config.serviceLabel) { $config.serviceLabel } else { "com.local.$serviceName" }

if ($DryRun) {
  Write-Output "dry-run: would delete task $taskName"
  exit 0
}

schtasks.exe /End /TN $taskName | Out-Null
schtasks.exe /Delete /TN $taskName /F | Out-Null
Write-Output "removed task $taskName"
