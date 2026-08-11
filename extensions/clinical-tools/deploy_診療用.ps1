# =====================================================================
# Digikar Clinical Tools 拡張 を build して「診療用(G:)」配置先へ配備する
# ---------------------------------------------------------------------
# 使い方（開発機=Dropbox と G: の両方が見えるPCで）:
#   1) PowerShell を開く
#   2) このスクリプトを実行:
#        powershell -ExecutionPolicy Bypass -File "deploy_診療用.ps1"
#   3) 診療用PCの Chrome で chrome://extensions を開き
#      「Digikar Clinical Tools」を再読み込み（更新ボタン）
#
# なぜスクリプト経由か: G:(Google Drive Stream) は自動化シェルから直接
#   書けず、popup.js が約430KBあるため、ビルド済み dist を丸ごとコピー
#   するのが最も確実（byte一致）。build も含めて毎回最新を配備します。
# =====================================================================
$ErrorActionPreference = 'Stop'

$ext  = 'C:\path\to\digikar\Line-apps\clinic-extension'
$dist = Join-Path $ext 'dist'
$dest = 'G:\<共有ドライブ>\Clinic\Chrome\診療用'

Write-Host '== 1/3 build ==' -ForegroundColor Cyan
Push-Location $ext
try {
    npm run build
} finally {
    Pop-Location
}

if (-not (Test-Path -LiteralPath $dist)) {
    throw "ビルド出力が見つかりません: $dist"
}
if (-not (Test-Path -LiteralPath $dest)) {
    throw "配置先が見つかりません: $dest （Google Drive がマウントされているか確認してください）"
}

Write-Host '== 2/3 copy dist -> 診療用 ==' -ForegroundColor Cyan
# dist の中身（manifest.json / src/popup.js / src/popup.html / src/background.js / icons）を上書き
Copy-Item -Path (Join-Path $dist '*') -Destination $dest -Recurse -Force

Write-Host '== 3/3 done ==' -ForegroundColor Green
$ver = (Get-Content -LiteralPath (Join-Path $dest 'manifest.json') -Raw | ConvertFrom-Json).version
Write-Host "配備完了: $dest  (version $ver)" -ForegroundColor Green
Write-Host '→ 診療用PCの Chrome chrome://extensions で「Digikar Clinical Tools」を再読み込みしてください。'
