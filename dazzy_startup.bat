@echo off
title DAZZY AI - Starting...

cd /d "C:\Users\nikhi\Desktop\dazzy-voice-companion (1)"

:: Face Security Check
echo DAZZY Security Check shuru ho rahi hai...
python face_security.py startup
if %errorlevel% neq 0 (
    echo Unauthorized access! PC shutdown ho raha hai...
    shutdown /s /t 5
    exit /b 1
)

echo Security check passed! DAZZY start ho rahi hai...

:: DAZZY Server Start karo
start "DAZZY Server" cmd /k "npm run dev"

:: Browser mein open karo (10 second baad)
timeout /t 10 /nobreak > nul
start http://localhost:3000

echo DAZZY Successfully Started!