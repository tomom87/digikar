<#
  Registers the Chrome Native Messaging host for this user (HKCU).

  Usage (run in the SAME Windows account that runs Chrome):
      powershell -ExecutionPolicy Bypass -File install.ps1 -ExtensionId <id>

  Get <id> from chrome://extensions after loading the unpacked extension
  (the long string under the extension's name, e.g. abcdefghijklmnopabcdefghijklmnop).

  What it does:
    1. Writes com.digikar.patient_list_export.json with the absolute host path
       and the extension's allowed origin.
    2. Creates HKCU\Software\Google\Chrome\NativeMessagingHosts\<host> pointing to it.
#>

param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-p]{32}$')]
  [string]$ExtensionId
)

$ErrorActionPreference = 'Stop'

$HostName = 'com.digikar.patient_list_export'
$batPath = Join-Path $PSScriptRoot 'patient_list_export_host.bat'
$manifestPath = Join-Path $PSScriptRoot ($HostName + '.json')

if (-not (Test-Path $batPath)) { throw "host launcher not found: $batPath" }

# 1) host manifest
$manifest = [ordered]@{
  name           = $HostName
  description    = 'Shimazu patient-list CSV exporter'
  path           = $batPath
  type           = 'stdio'
  allowed_origins = @("chrome-extension://$ExtensionId/")
}
$json = $manifest | ConvertTo-Json -Depth 5
# UTF-8 without BOM (Chrome is picky about BOM in the manifest)
[System.IO.File]::WriteAllText($manifestPath, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "manifest written: $manifestPath"

# 2) registry (per-user)
$regKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\' + $HostName
New-Item -Path $regKey -Force | Out-Null
Set-ItemProperty -Path $regKey -Name '(Default)' -Value $manifestPath
Write-Host "registry set: $regKey -> $manifestPath"

Write-Host ''
Write-Host 'Done. Restart Chrome (fully quit) so it picks up the host, then use the extension popup.'
