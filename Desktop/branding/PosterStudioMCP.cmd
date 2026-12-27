@echo off
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0PosterStudioLocal.exe" "%~dp0resources\app\mcp.mjs"
exit /b %errorlevel%
