@echo off
title Rastgen
cd /d "%~dp0"

echo Iniciando Rastgen...
start "" http://localhost:3000

node server.js

pause