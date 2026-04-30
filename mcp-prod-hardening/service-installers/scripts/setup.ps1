param(
  [string]$Config = "",
  [switch]$Yes
)
$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$ArgsList = @((Join-Path $Root "scripts/setup-wizard.mjs"))
if ($Config -ne "") { $ArgsList += @("--config", $Config) }
if ($Yes) { $ArgsList += "--yes" }
node @ArgsList
