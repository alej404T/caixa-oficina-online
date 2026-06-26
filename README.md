# Caixa da Oficina Online

Sistema web para controle financeiro de oficinas, feito como MVP para estudo e demonstracao.

## O que o projeto faz

- Login privado com sessao segura.
- Paineis separados para admin, dono da oficina, funcionario e mecanico.
- Dono ve somente a propria oficina, equipe, aprovacoes, ponto, caixa, boletos e historico.
- Funcionario registra caixa, entradas, saidas e boletos da propria oficina.
- Mecanico entra apenas para bater ponto, sem acesso ao financeiro.
- Abertura e fechamento do caixa ficam no historico com nome e horario.
- Edicoes importantes feitas por funcionario viram pedido para o dono aprovar.
- Boletos guardam chave NF-e/DANFE, empresa, pedido/OS e link DANFE.
- Relatorio PDF do dia com movimentacoes, boletos e ponto.
- Backup local em JSON e restauracao de backup com confirmacao.
- Banco SQLite para demonstracao e MVP.

## Como rodar localmente

```bash
npm install
npm start
```

Depois abra:

```text
http://127.0.0.1:8080
```

## Variaveis de ambiente

Veja o arquivo `.env.example`.

```text
PORT=8080
DATA_DIR=./data
COOKIE_SECURE=false
```

## Usuarios de demonstracao

As contas abaixo sao apenas para demonstracao local.

- `admin` / `2389778`
- `rubian` / `12345678`
- `arthur` / `12345678`
- `salviano` / `12345678`
- `lucas` / `12345678`
- `joao` / `12345678`
- `juan` / `12345678`
- `branco` / `12345678`
- `patrick` / `12345678`
- `ze` / `12345678`
- `espaco` / `12345678`

## Seguranca

- Nao publique a pasta `data`.
- Troque todas as senhas temporarias antes de qualquer uso real.
- Use HTTPS em producao.
- Configure `DATA_DIR` em volume persistente quando hospedar.
- Use backup periodico para preservar os dados.

## Observacao

Este projeto foi criado para aprendizado e portfolio. Para uso comercial, ainda e necessario revisar infraestrutura, backups, monitoramento, LGPD e seguranca operacional.
