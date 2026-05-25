@echo off
echo DAZZY Auto-Startup Setup shuru ho raha hai...

:: Startup folder mein shortcut banao
set STARTUP_FOLDER=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
set PROJECT_PATH=C:\Users\nikhi\Desktop\dazzy-voice-companion (1)

:: Shortcut create karo PowerShell se
powershell -Command "$WshShell = New-Object -ComObject WScript.Shell; $Shortcut = $WshShell.CreateShortcut('%STARTUP_FOLDER%\DAZZY.lnk'); $Shortcut.TargetPath = '%PROJECT_PATH%\dazzy_startup.bat'; $Shortcut.WorkingDirectory = '%PROJECT_PATH%'; $Shortcut.WindowStyle = 1; $Shortcut.Save()"

echo.
echo ✅ Auto-startup setup complete!
echo Ab PC start hone pe DAZZY automatically start hogi!
echo.
pause