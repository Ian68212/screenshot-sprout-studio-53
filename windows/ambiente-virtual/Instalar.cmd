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
if not exist "%compiler%" goto erro
"%compiler%" /nologo /target:exe /reference:System.Management.dll /out:"%bin%\CloudBridge.exe" /reference:System.Web.Extensions.dll "%~dp0CloudBridge.cs" || goto erro
for %%F in (manifest.json background.js popup.html popup.js) do if not exist "%~dp0extensao\%%F" goto erro
xcopy "%~dp0extensao\*" "%bin%\extensao\" /E /I /Y >nul || goto erro
copy /Y "%~dp0com.rodrinox.cloud.json" "%bin%\com.rodrinox.cloud.json" >nul || goto erro
copy /Y "%~dp0marca.png" "%bin%\marca.png" >nul || goto erro
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.rodrinox.cloud" /ve /d "%bin%\com.rodrinox.cloud.json" /f >nul || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente" /ve /d "URL:Rodrinox Ambiente Virtual" /f >nul || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente" /v "URL Protocol" /d "" /f >nul || goto erro
reg add "HKCU\Software\Classes\rodrinox-ambiente\shell\open\command" /ve /d "\"%bin%\Ambiente.exe\"" /f >nul || goto erro
start "" "%bin%\Ambiente.exe"
exit /b 0
:erro
echo Nao foi possivel instalar. Confira o erro acima.
pause
exit /b 1
