@echo off
cd /d "%~dp0"
echo SpotiVinyl is available at http://127.0.0.1:8000/
echo Open this address in your browser. Press Ctrl+C to stop.
where py >nul 2>&1
if not errorlevel 1 (
  py -m http.server 8000 --bind 127.0.0.1
) else (
  python -m http.server 8000 --bind 127.0.0.1
)
pause
