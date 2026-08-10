@echo off
cd /d "%~dp0server"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден. Установите его с https://nodejs.org ^(версия 18 или новее^) и запустите этот файл снова.
  pause
  exit /b 1
)

if not exist .env (
  copy .env.example .env >nul
  echo Создан server\.env - откройте его блокнотом и впишите свой ANTHROPIC_API_KEY.
  echo Без ключа приложение всё равно откроется: можно грузить модель и референсы,
  echo не будет работать только кнопка "Сравнить с референсом".
)

if not exist node_modules (
  echo Устанавливаю зависимости ^(один раз^)...
  call npm install
)

start "" http://localhost:3000
echo Запускаю Matchpoint на http://localhost:3000 - не закрывайте это окно.
node index.js
pause
