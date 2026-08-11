<#
  Shimazu patient-list export — Chrome Native Messaging host

  Reads ONE native-messaging message from stdin:
      { "patients": [ { "id": "...", "name": "..." }, ... ] }
  Writes a CSV to the Shimazu folder and replies on stdout:
      { "ok": true, "count": N, "path": "..." }   or   { "ok": false, "error": "..." }

  CSV format (matches the sample the Shimazu watcher accepted):
      - UTF-8 WITH BOM, CRLF line endings
      - header: 患者ID,患者名
      - RFC4180 quoting only when needed

  IMPORTANT: nothing must be written to stdout except the length-prefixed
  protocol bytes, or Chrome will see a corrupt response. All diagnostics go
  to the log file only. No Write-Host / Write-Output anywhere.
#>

$ErrorActionPreference = 'Stop'

# ===== config =====
# 出力先は既定で島津フォルダ。検証時は環境変数 SHIMAZU_OUTDIR で差し替え可能。
$OutDir = if ($env:SHIMAZU_OUTDIR) { $env:SHIMAZU_OUTDIR } else { 'G:\<共有ドライブ>\Clinic\Shimazu' }
$FilePrefix = 'PatientList'

# ===== log (never stdout) =====
$LogDir = Join-Path $PSScriptRoot 'logs'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
$LogFile = Join-Path $LogDir ('host_{0:yyyyMMdd}.log' -f (Get-Date))
function Write-Log { param([string]$m) Add-Content -Path $LogFile -Value ('{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $m) -Encoding UTF8 }

function Format-CsvField {
  param([string]$v)
  if ($null -eq $v) { return '' }
  if ($v -match '[",\r\n]') { return '"' + ($v -replace '"', '""') + '"' }
  return $v
}

# ===== native messaging I/O =====
function Read-Message {
  $stdin = [Console]::OpenStandardInput()
  $lenBytes = New-Object byte[] 4
  $got = 0
  while ($got -lt 4) {
    $r = $stdin.Read($lenBytes, $got, 4 - $got)
    if ($r -le 0) { return $null } # stdin closed with no message
    $got += $r
  }
  $len = [BitConverter]::ToUInt32($lenBytes, 0)
  if ($len -eq 0) { return '' }
  $buf = New-Object byte[] $len
  $got = 0
  while ($got -lt $len) {
    $r = $stdin.Read($buf, $got, $len - $got)
    if ($r -le 0) { break }
    $got += $r
  }
  return [System.Text.Encoding]::UTF8.GetString($buf, 0, $got)
}

function Write-Message {
  param([string]$json)
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $out = [Console]::OpenStandardOutput()
  $out.Write([BitConverter]::GetBytes([uint32]$bytes.Length), 0, 4)
  $out.Write($bytes, 0, $bytes.Length)
  $out.Flush()
}

function Send-Result {
  param([hashtable]$obj)
  try { Write-Message ($obj | ConvertTo-Json -Compress) } catch {}
}

try {
  $raw = Read-Message
  if ($null -eq $raw -or $raw -eq '') {
    Write-Log 'empty stdin / no message'
    Send-Result @{ ok = $false; error = 'no message received' }
    exit 0
  }

  $msg = $raw | ConvertFrom-Json
  $patients = @($msg.patients)
  Write-Log ("received {0} patients" -f $patients.Count)
  if ($patients.Count -eq 0) {
    Send-Result @{ ok = $false; error = 'patients was empty' }
    exit 0
  }

  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append("患者ID,患者名`r`n")
  $written = 0
  $skipped = 0
  foreach ($p in $patients) {
    $id = [string]$p.id
    $name = [string]$p.name
    if ([string]::IsNullOrWhiteSpace($id) -or [string]::IsNullOrWhiteSpace($name)) { $skipped++; continue }
    [void]$sb.Append((Format-CsvField $id))
    [void]$sb.Append(',')
    [void]$sb.Append((Format-CsvField $name))
    [void]$sb.Append("`r`n")
    $written++
  }
  if ($skipped -gt 0) { Write-Log ("skipped {0} (empty id/name)" -f $skipped) }
  if ($written -le 0) {
    Send-Result @{ ok = $false; error = 'no valid rows' }
    exit 0
  }

  if (-not (Test-Path $OutDir)) {
    Write-Log ("OutDir missing: {0}" -f $OutDir)
    Send-Result @{ ok = $false; error = ('output folder not found: ' + $OutDir) }
    exit 0
  }

  # atomic write: temp -> move
  $stamp = '{0:yyyyMMddHHmmssfff}' -f (Get-Date)
  $fileName = "${FilePrefix}_${stamp}.csv"
  $finalPath = Join-Path $OutDir $fileName
  $tmpPath = Join-Path ([System.IO.Path]::GetTempPath()) $fileName
  $utf8Bom = New-Object System.Text.UTF8Encoding($true)
  [System.IO.File]::WriteAllText($tmpPath, $sb.ToString(), $utf8Bom)
  Move-Item -LiteralPath $tmpPath -Destination $finalPath -Force

  Write-Log ("wrote {0} rows -> {1}" -f $written, $finalPath)
  Send-Result @{ ok = $true; count = $written; path = $finalPath }
  exit 0
}
catch {
  try { Write-Log ("ERROR: " + $_.Exception.Message) } catch {}
  Send-Result @{ ok = $false; error = $_.Exception.Message }
  exit 0
}
