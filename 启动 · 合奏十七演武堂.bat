@echo off
chcp 65001 >nul
cd /d "%~dp0"
python collab17\collab17_app.py
if errorlevel 1 (
  python3 collab17\collab17_app.py
)
pause
