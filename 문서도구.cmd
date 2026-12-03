@echo off
setlocal
chcp 65001 >nul
node "%~dp0document-tools.mjs" %*
if errorlevel 1 pause
