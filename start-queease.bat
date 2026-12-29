@echo off
title QueEase Launcher
echo Starting QueEase Backend (Port 5000)...
start "QueEase Backend" cmd /k "cd /d %~dp0backend && npm start"
echo Starting QueEase Frontend (Port 5173)...
start "QueEase Frontend" cmd /k "cd /d %~dp0frontend && npm run dev"
echo Both servers started. Open http://localhost:5173 in your browser.
