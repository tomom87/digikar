<#
  Removes the Native Messaging host registration (HKCU). The files are left in place.
  Usage: powershell -ExecutionPolicy Bypass -File uninstall.ps1
#>
$ErrorActionPreference = 'Stop'
$HostName = 'com.digikar.patient_list_export'
$regKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\' + $HostName
if (Test-Path $regKey) {
  Remove-Item -Path $regKey -Force
  Write-Host "removed: $regKey"
} else {
  Write-Host "not registered: $regKey"
}
