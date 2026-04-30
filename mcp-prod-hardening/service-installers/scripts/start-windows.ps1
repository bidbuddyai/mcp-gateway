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
$hubPort = if ($env:MCP_HUB_PORT) { $env:MCP_HUB_PORT } else { '37373' }
$hubConfig = Join-Path $Root 'config/mcp-servers.json'
$hubCmd = Join-Path $Root 'node_modules/.bin/mcp-hub'
if (Test-Path "$hubCmd.cmd") { $hubCmd = "$hubCmd.cmd" }

if ($DryRun) {
  Write-Output "dry-run: would launch $hubCmd --port $hubPort --config $hubConfig"
  exit 0
}

& $hubCmd --port $hubPort --config $hubConfig
