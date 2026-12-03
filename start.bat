@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "BUN_EXE="
where bun >nul 2>nul && set "BUN_EXE=bun"

if not defined BUN_EXE (
  if exist "%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\bun\bun.exe" (
    set "BUN_EXE=%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\resources\bun\bun.exe"
  )
)

if not defined BUN_EXE (
  echo Не найден Bun. Установи его командой в PowerShell:
  echo   irm bun.sh/install.ps1 ^| iex
  echo и запусти этот файл снова.
  pause
  exit /b 1
)

echo Запускаю бота. Для остановки закрой это окно.
"%BUN_EXE%" run src/index.ts
pause
