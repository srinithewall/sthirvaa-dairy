@echo off
rem Starts the shed agent. First run creates .venv and installs what it needs.
rem To start it when Windows starts: put a shortcut to this file in shell:startup
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Setting up Python environment...
  python -m venv .venv || goto :nopython
  .venv\Scripts\python -m pip install -q -r requirements.txt || goto :eof
)
if not exist config.toml (
  copy config.example.toml config.toml >nul
  echo Created config.toml - open it, paste the device token and the camera address, then run this again.
  notepad config.toml
  goto :eof
)
:loop
.venv\Scripts\python shed_agent.py %*
if "%~1"=="--test" goto :eof
echo Agent stopped - restarting in 30 seconds. Close this window to stop it.
timeout /t 30 /nobreak >nul
goto loop

:nopython
echo Python 3.11 or newer is needed: https://www.python.org/downloads/ (tick "Add to PATH").
pause
