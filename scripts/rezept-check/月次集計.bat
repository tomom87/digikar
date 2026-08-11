@echo off
setlocal
REM 外来EFの月次集計。zipを置いたあとに実行する。
REM   1) 対象年月を聞く（未入力なら先月）
REM   2) ef_summary.py を実行し、_metrics.json とサマリMDを作る
REM   3) イントラの「レセプトデータ受け取り」ページに集計が表示されるようになる

cd /d "%~dp0"

set YM=%1
if "%YM%"=="" (
  for /f %%i in ('powershell -NoProfile -Command "(Get-Date).AddMonths(-1).ToString('yyyyMM')"') do set YM=%%i
)
set /p INPUT=対象年月 [%YM%]: 
if not "%INPUT%"=="" set YM=%INPUT%

set /p PW=zipのパスワード: 

python ef_summary.py %YM% --password %PW% --out "..\receipt_%YM%\ef_%YM%.md"
if errorlevel 1 (
  echo.
  echo 失敗しました。年月とパスワードを確認してください。
) else (
  echo.
  echo 完了しました。イントラの 月次レポート ^> レセプトデータ受け取り で確認できます。
)
echo.
pause
