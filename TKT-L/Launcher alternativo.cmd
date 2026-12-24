@echo off
setlocal
for %%I in ("%~dp0..\TKT-L.ps1") do set "PS1=%%~fI"
if not exist "%PS1%" (
    echo No se encontro TKT-L.ps1 en la carpeta raiz.
    pause
    exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -STA -ExecutionPolicy RemoteSigned -File "%PS1%"
set "launcherExit=%errorlevel%"
if not "%launcherExit%"=="0" (
    echo(
    echo El lanzador termino con el codigo %launcherExit%.
    echo Si Windows marco el archivo al descargarlo, revisa sus propiedades.
    pause
)
exit /b %launcherExit%