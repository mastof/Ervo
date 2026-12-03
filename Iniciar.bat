@echo off
rem Inicia o Ervo neste computador: banco PostgreSQL local (pasta .postgres) + servidor.
cd /d "%~dp0"
if exist ".postgres\pgsql\bin\pg_ctl.exe" (
  ".postgres\pgsql\bin\pg_ctl.exe" -D ".postgres\data" status >nul 2>&1
  if errorlevel 1 (
    echo Iniciando o banco de dados...
    ".postgres\pgsql\bin\pg_ctl.exe" -D ".postgres\data" -l ".postgres\postgres.log" -o "-p 5432 -c listen_addresses=localhost" -w start >nul
  )
)
if not exist "node_modules\pg" (
  echo Instalando dependencias...
  call npm install --omit=dev
)
start "" http://localhost:3000
node server.js
pause
