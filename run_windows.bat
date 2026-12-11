@echo off
setlocal EnableExtensions
cd /d "%~dp0"

rem Select the newest Python 3 installation available through the Windows launcher.
set "PYTHON_LAUNCHER="
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
  if not errorlevel 1 set "PYTHON_LAUNCHER=py -3"
)

rem Fall back to the regular python command when the launcher is unavailable.
if not defined PYTHON_LAUNCHER (
  where python >nul 2>nul
  if not errorlevel 1 (
    python -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
    if not errorlevel 1 set "PYTHON_LAUNCHER=python"
  )
)

if not defined PYTHON_LAUNCHER goto python_missing

rem Recreate an old virtual environment instead of failing on Python 3.10 or earlier.
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
  if errorlevel 1 (
    echo Existing virtual environment uses an unsupported Python version. Recreating it...
    rmdir /s /q ".venv"
  )
)

if not exist ".venv\Scripts\python.exe" (
  echo Creating the MarketPilot Python environment...
  %PYTHON_LAUNCHER% -m venv .venv
  if errorlevel 1 goto failed
)

echo Installing or updating MarketPilot dependencies...
".venv\Scripts\python.exe" -m pip install --upgrade pip
if errorlevel 1 goto failed
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto failed

rem Do not accidentally attach to an unrelated service already using port 8000.
netstat -ano -p tcp | findstr /R /C:":8000 .*LISTENING" >nul
if not errorlevel 1 (
  powershell -NoProfile -Command "try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 3; if ($health.app -eq 'MarketPilot Lab') { exit 0 }; exit 1 } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 goto server_ready
  echo Port 8000 is already used by another application.
  echo Close that application or change its port before starting MarketPilot.
  goto failed
)

echo Starting the local MarketPilot server...
start "MarketPilot Server" /min cmd /k ""%CD%\.venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

rem Wait for the health endpoint instead of relying on a fixed three-second delay.
for /L %%I in (1,1,30) do (
  powershell -NoProfile -Command "try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 2; if ($health.app -eq 'MarketPilot Lab') { exit 0 }; exit 1 } catch { exit 1 }" >nul 2>nul
  if not errorlevel 1 goto server_ready
  timeout /t 1 /nobreak >nul
)

echo MarketPilot did not become ready. Check the minimized server window for the error.
goto failed

:server_ready
start "" "http://127.0.0.1:8000"
echo MarketPilot is ready in your browser.
echo Keep the MarketPilot Server window open while you use the application.
exit /b 0

:python_missing
echo Python 3.11 or newer is required.
echo Install Python from https://www.python.org/downloads/ and enable the Windows launcher.
goto failed

:failed
echo MarketPilot could not be started. Review the message above and try again.
pause
exit /b 1
