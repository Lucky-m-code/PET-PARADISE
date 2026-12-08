@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 24 LTS from https://nodejs.org/en/download
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number); if (a<22 || (a===22 && b<13)){console.error('Pet Paradise requires Node.js 22.13+; install Node.js 24 LTS. Current: '+process.version);process.exit(1)}"
if errorlevel 1 (
  pause
  exit /b 1
)
node -e "const fs=require('fs'),crypto=require('crypto');if(!fs.existsSync('.env')){const e=fs.readFileSync('.env.example','utf8').replace(/^APP_SECRET=.*$/m,'APP_SECRET='+crypto.randomBytes(48).toString('hex'));fs.writeFileSync('.env',e,{mode:0o600});console.log('Created a private local .env with a persistent random APP_SECRET.')}"
if errorlevel 1 (
  pause
  exit /b 1
)
echo.
echo Pet Paradise ^| Open http://localhost:4000 after the server starts.
echo First time? Close this window, put ADMIN_EMAIL and ADMIN_PASSWORD in the .env file, run: npm run bootstrap:admin
echo Keep this window open while using the local website.
echo.
node server/index.mjs
if errorlevel 1 (
  echo.
  echo Startup failed. Please read the error shown above.
)
pause
