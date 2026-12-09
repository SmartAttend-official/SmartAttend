@echo off
color 0b
title SmartAttend System Launcher

echo ==================================================
echo   Starting SmartAttend Node.js Backend Server...
echo ==================================================
pushd "%~dp0\.."
start "SmartAttend API Server" cmd /k "npm start"

echo.
echo Waiting for server to initialize...
timeout /t 3 /nobreak >nul

echo.
echo ==================================================
echo   Opening Professor Portal...
echo ==================================================
start "" "html\Login.html"
popd

exit
