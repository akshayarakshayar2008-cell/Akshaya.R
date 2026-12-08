@echo off
title GIRLSAFE - School & College Safety Monitoring System
cd /d "%~dp0"

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "C:\Users\Admin\AppData\Local\Programs\nodejs\node.exe" (
    set "PATH=C:\Users\Admin\AppData\Local\Programs\nodejs;%PATH%"
    set "NODE_EXE=C:\Users\Admin\AppData\Local\Programs\nodejs\node.exe"
  ) else (
    echo Node.js was not found. Please install Node.js LTS.
    pause
    exit /b 1
  )
)

netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul 2>nul
if %errorlevel%==0 (
  echo GIRLSAFE is already running! Opening http://localhost:3000 in your browser...
  start "" "http://localhost:3000"
  exit /b 0
)

echo.
echo Starting GIRLSAFE Server and opening your browser...
echo Website: http://localhost:3000
echo Keep this window open while using GIRLSAFE (Ctrl+C to stop).
echo.
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start "" "http://localhost:3000""
"%NODE_EXE%" server.js
pause
