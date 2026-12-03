@echo off
setlocal
set "app=%LOCALAPPDATA%\Rodrinox\AmbienteVirtual"
set "compiler=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%compiler%" set "compiler=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%app%" mkdir "%app%"
"%compiler%" /nologo /target:winexe /out:"%app%\Ambiente.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "%~dp0Ambiente.cs" || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente" /ve /d "URL:Rodrinox Ambiente Virtual" /f >nul || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente" /v "URL Protocol" /d "" /f >nul || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente\shell\open\command" /ve /d "\"%app%\Ambiente.exe\"" /f >nul || goto erro
start "" "%app%\Ambiente.exe"
exit /b 0
:erro
echo Nao foi possivel instalar. Feche o Ambiente virtual se estiver aberto.
pause
exit /b 1
