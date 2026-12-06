@echo off
setlocal
set "app=%LOCALAPPDATA%\Rodrinox\AmbienteVirtual"
set "compiler=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%compiler%" set "compiler=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
rem Compile in a fresh directory so a locked previous executable is never overwritten.
for /f %%G in ('powershell.exe -NoProfile -NonInteractive -Command "[Guid]::NewGuid().ToString()"') do set "buildid=%%G"
if not defined buildid goto erro
set "bin=%app%\versoes\%buildid%"
mkdir "%bin%" || goto erro
"%compiler%" /nologo /target:winexe /out:"%bin%\Ambiente.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "%~dp0Ambiente.cs" || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente" /ve /d "URL:Rodrinox Ambiente Virtual" /f >nul || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente" /v "URL Protocol" /d "" /f >nul || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente\shell\open\command" /ve /d "\"%bin%\Ambiente.exe\"" /f >nul || goto erro
start "" "%bin%\Ambiente.exe"
exit /b 0
:erro
echo Nao foi possivel instalar. Confira o erro acima.
pause
exit /b 1
