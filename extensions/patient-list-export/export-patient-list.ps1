<#
.SYNOPSIS
  デジカル登録患者（Supabaseミラー）から「患者ID,患者名」のCSVを生成し、
  島津連携フォルダに出力する。Task Scheduler で 1日1回 実行する想定。

.DESCRIPTION
  データの流れ:
    デジカル  --(dr-extension / bulk-upsert-digikar-patients)-->  Supabase patients テーブル
    Supabase  --(本スクリプト: list-registered-patients を叩く)-->  Shimazu フォルダの CSV

  本スクリプトは Supabase の Edge Function `list-registered-patients` を staffToken 認証で
  呼び出し、digikar_status='registered'（=デジカルに登録済み）の患者一覧を取得する。
  デジカルのブラウザcookieは不要なので、ヘッドレスのスケジュール実行が可能。

  出力CSVはサンプル(PatientListSample_*_end.csv)と同一フォーマット:
    - 文字コード: UTF-8 (BOM付き)   ← 文字化け防止
    - 改行: CRLF
    - ヘッダー: 患者ID,患者名
    - 値はRFC4180準拠で必要時のみダブルクオート

  原子的書き込み: 一時ファイルに書き切ってから出力フォルダへ Move する。
  監視プロセスが半端な内容を拾わないようにするため。

.NOTES
  失敗時は終了コード 1。Task Scheduler 側で失敗を検知できる。
#>

[CmdletBinding()]
param(
  # 出力先フォルダ（島津の取込監視フォルダ）。必要なら 'work' サブフォルダ等に変更。
  [string]$OutDir = 'G:\<共有ドライブ>\Clinic\Shimazu',

  # 出力ファイル名のプレフィックス。実行時に _<timestamp>.csv が付く。
  [string]$FilePrefix = 'PatientList',

  # 患者IDとして使う項目: 'orca'   = デジカル患者番号 (orca_patient_id)  ★推奨/既定
  #                       'digikar'= デジカル内部ID   (digikar_patient_id)
  [ValidateSet('orca', 'digikar')]
  [string]$IdField = 'orca',

  # 姓名の連結文字。デジカルの氏名は「姓　名」(全角スペース区切り)が既定。
  [string]$NameSeparator = [char]0x3000  # 全角スペース
)

$ErrorActionPreference = 'Stop'

# ===== 設定 =====
$SupabaseUrl = 'https://YOUR-PROJECT-REF.supabase.co'
# anon キー（Edge Function 呼び出しの Authorization 用。公開鍵相当でRLSはバイパスしない）
$AnonKey = 'YOUR_SUPABASE_ANON_KEY'
# スタッフパスワード（staffToken生成用）。Supabase secrets の STAFF_PASSWORD と一致させる。
$StaffPassword = $env:STAFF_PASSWORD   # 環境変数で渡す（ソースに直書きしない）
$StaffSalt = $env:STAFF_SALT       # 環境変数で渡す（ソースに直書きしない）

# ===== ログ =====
$LogDir = Join-Path $PSScriptRoot 'logs'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
$LogFile = Join-Path $LogDir ('export_{0:yyyyMMdd}.log' -f (Get-Date))
function Write-Log {
  param([string]$Message)
  $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $Message
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
  Write-Output $line
}

# ===== CSVエスケープ (RFC4180) =====
function Format-CsvField {
  param([string]$Value)
  if ($null -eq $Value) { return '' }
  if ($Value -match '[",\r\n]') {
    return '"' + ($Value -replace '"', '""') + '"'
  }
  return $Value
}

try {
  Write-Log "=== export-patient-list 開始 (IdField=$IdField) ==="

  # --- staffToken 生成: base64( SHA256( password + salt ) ) ---
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $hash = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($StaffPassword + $StaffSalt))
  $staffToken = [System.Convert]::ToBase64String($hash)

  # --- Edge Function 呼び出し ---
  $headers = @{ 'Authorization' = "Bearer $AnonKey"; 'Content-Type' = 'application/json' }
  $body = @{ staffToken = $staffToken } | ConvertTo-Json -Compress
  $resp = Invoke-RestMethod -Uri "$SupabaseUrl/functions/v1/list-registered-patients" `
    -Method Post -Headers $headers -Body $body -TimeoutSec 60
  $patients = @($resp.patients)
  Write-Log "取得患者数: $($patients.Count)"
  if ($patients.Count -eq 0) {
    throw '患者が0件。CSVは生成しない（誤って空リストで上書きしないため）。'
  }

  # --- 行生成 ---
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append("患者ID,患者名`r`n")  # ヘッダー
  $skipped = 0
  foreach ($p in $patients) {
    $id = if ($IdField -eq 'orca') { $p.orcaPatientId } else { $p.digikarPatientId }
    $fam = if ($p.familyName) { [string]$p.familyName } else { '' }
    $giv = if ($p.givenName) { [string]$p.givenName } else { '' }
    $name = ($fam, $giv | Where-Object { $_ -ne '' }) -join $NameSeparator

    if ([string]::IsNullOrWhiteSpace([string]$id) -or [string]::IsNullOrWhiteSpace($name)) {
      $skipped++
      continue
    }
    $line = (Format-CsvField ([string]$id)) + ',' + (Format-CsvField $name)
    [void]$sb.Append($line)
    [void]$sb.Append("`r`n")
  }
  if ($skipped -gt 0) { Write-Log "ID/氏名が空でスキップ: $skipped 件" }

  $written = $patients.Count - $skipped
  if ($written -le 0) { throw '有効な行が0件。CSVは生成しない。' }

  # --- 原子的書き込み: 一時ファイル → Move ---
  if (-not (Test-Path $OutDir)) { throw "出力先フォルダが存在しない: $OutDir" }
  $stamp = '{0:yyyyMMddHHmmssfff}' -f (Get-Date)
  $fileName = "${FilePrefix}_${stamp}.csv"
  $finalPath = Join-Path $OutDir $fileName
  $tmpPath = Join-Path ([System.IO.Path]::GetTempPath()) $fileName

  # UTF-8 BOM付きで書き出し（StringBuilderは既にCRLF）
  $utf8Bom = New-Object System.Text.UTF8Encoding($true)
  [System.IO.File]::WriteAllText($tmpPath, $sb.ToString(), $utf8Bom)
  Move-Item -LiteralPath $tmpPath -Destination $finalPath -Force

  Write-Log "出力完了: $finalPath ($written 行)"
  Write-Log "=== 正常終了 ==="
  exit 0
}
catch {
  $msg = $_.Exception.Message
  try { Write-Log "ERROR: $msg" } catch {}
  Write-Error $msg
  exit 1
}
