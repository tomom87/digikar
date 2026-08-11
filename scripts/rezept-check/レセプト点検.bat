@echo off
setlocal
REM Monthly rezept check. Run between the 1st and 9th, before the 10th deadline.
REM   1) satei_ingest.py  - rebuild the assessment/return ledger from return\
REM   2) rezept_check.py  - check the current month's claim before sending
REM NOTE: keep this file ASCII only. Japanese text in a .bat breaks under chcp 65001.

cd /d "%~dp0"

set YM=%1
if "%YM%"=="" (
  for /f %%i in ('powershell -NoProfile -Command "(Get-Date).AddMonths(-1).ToString('yyyyMM')"') do set YM=%%i
)
set /p INPUT=Shinryo year-month (YYYYMM) [%YM%]:
if not "%INPUT%"=="" set YM=%INPUT%

set PW=%EF_ZIP_PASSWORD%
if "%PW%"=="" set /p PW=EF zip password:

echo.
echo === 1/2  satei ledger ===
python satei_ingest.py
if errorlevel 1 echo   (skipped or failed - see the message above)

echo.
echo === 2/2  pre-claim check %YM% ===
python rezept_check.py %YM% --ef-password %PW% --with-names
if errorlevel 1 (
  echo.
  echo FAILED. Check the year-month and the zip password.
  goto :end
)

echo.
echo Done. Open receipt_%YM%\check_%YM%.md
echo The report contains patient names - keep it under clinic-dev, not Dropbox.

:end
echo.
pause
