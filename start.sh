#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/server"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js не найден. Установите его с https://nodejs.org (версия 18 или новее) и запустите этот скрипт снова."
  read -p "Нажмите Enter, чтобы закрыть..."
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Создан server/.env — откройте его и впишите свой ANTHROPIC_API_KEY."
  echo "Без ключа приложение всё равно откроется: можно грузить модель и референсы,"
  echo "не будет работать только кнопка «Сравнить с референсом»."
fi

if [ ! -d node_modules ]; then
  echo "Устанавливаю зависимости (один раз)..."
  npm install
fi

PORT="${PORT:-3000}"

( sleep 1.5
  if command -v open >/dev/null 2>&1; then open "http://localhost:$PORT"
  elif command -v xdg-open >/dev/null 2>&1; then xdg-open "http://localhost:$PORT"
  fi
) &

echo "Запускаю Matchpoint на http://localhost:$PORT — оставьте это окно открытым."
node index.js
