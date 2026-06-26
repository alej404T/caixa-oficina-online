@echo off
cd /d "%~dp0"
echo Iniciando o Caixa da Oficina...
echo.
echo Depois que aparecer o endereco, abra no navegador.
echo Normalmente sera: http://127.0.0.1:8080
echo Se a porta estiver ocupada, o sistema mostra outro endereco.
echo.
node server.js
pause
