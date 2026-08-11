@echo off
REM Chrome Native Messaging host launcher.
REM Must emit nothing to stdout except what the .ps1 writes (protocol bytes).
powershell.exe -NonInteractive -NoProfile -ExecutionPolicy Bypass -File "%~dp0patient_list_export_host.ps1"
