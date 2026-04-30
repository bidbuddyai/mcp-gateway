param(
  [switch]$DryRun,
  [switch]$Validate
)
$ErrorActionPreference = 'Stop'
$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $Root

function Get-JsonConfig {
  $path = Join-Path $Root 'config/app.config.json'
  if (-not (Test-Path $path)) { throw "missing config/app.config.json" }
  return Get-Content $path -Raw | ConvertFrom-Json
}

function Get-TaskPaths {
  param($Config)
  $serviceName = if ($Config.serviceName) { $Config.serviceName } else { "mcp-shell-filesystem-hub-$($Config.machineId)" }
  $taskName = if ($Config.serviceLabel) { $Config.serviceLabel } else { "com.local.$serviceName" }
  $xmlPath = Join-Path $Root "service/windows/$serviceName.task.xml"
  [pscustomobject]@{ ServiceName = $serviceName; TaskName = $taskName; XmlPath = $xmlPath }
}

$config = Get-JsonConfig
$paths = Get-TaskPaths -Config $config

if ($Validate) {
  if (-not (Get-Command schtasks.exe -ErrorAction SilentlyContinue)) { throw 'schtasks.exe not available' }
  [xml](Get-Content $paths.XmlPath -Raw) | Out-Null
}

if ($DryRun) {
  Get-Content $paths.XmlPath
  Write-Output "dry-run: would register task $($paths.TaskName) from $($paths.XmlPath)"
  exit 0
}

schtasks.exe /Create /TN $paths.TaskName /XML $paths.XmlPath /F | Out-Null
Write-Output "installed task $($paths.TaskName)"
