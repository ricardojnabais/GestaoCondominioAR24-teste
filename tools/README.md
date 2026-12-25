# Ferramentas locais da administração

Estes scripts correm **no PC da administração**, nunca no browser nem no GitHub.
Não contêm dados: leem tudo do Firebase com a chave de serviço.

## Regras (obrigatórias)
- A chave de serviço (`*.json` do Firebase) fica **fora** desta pasta e de qualquer repositório.
- Os ficheiros que os scripts produzem (ex.: passwords) ficam **fora** do repositório e são apagados depois de usados.
- Os scripts recusam caminhos dentro de um repositório git.

## contas-condominos.mjs
Instalar uma vez (nesta pasta): `npm install`

| Comando | O que faz |
|---|---|
| `node contas-condominos.mjs estado --chave <chave.json>` | Lista as contas e o estado da troca de password |
| `node contas-condominos.mjs criar <email> --tenant <id> --chave <chave.json> [--sim]` | Condómino novo: cria a conta sem password conhecida; depois "Enviar reposição de password" |
| `node contas-condominos.mjs desativar <email> --chave <chave.json> [--sim]` | Desliga o acesso ao portal (ex.: condómino que vendeu a fração); `reativar` volta a ligar |
| `node contas-condominos.mjs iniciais --chave <chave.json> --saida <passwords.csv>` | Simula: mostra quem nunca mudou a password |
| `… iniciais … --sim` | Aplica: password aleatória (16 caracteres) + troca obrigatória |
| `node contas-condominos.mjs nova <email> --chave … --saida … --sim` | O mesmo para uma conta |
| `node contas-condominos.mjs ativar --chave <chave.json>` | Ativa quem já escolheu a sua password |
| `node contas-condominos.mjs bloquear --chave <chave.json> [--sim]` | **(recomendado)** Quem nunca mudou fica com password aleatória que ninguém conhece; escolhe a sua por "Esqueci-me da palavra-passe" ou pelo botão "Enviar reposição de password" |

Fluxo recomendado: `estado` → `bloquear --sim` → cada condómino usa "Esqueci-me da palavra-passe" (ou a administração envia a reposição) → `estado` até todos "ok".

Fluxo alternativo (sem email): `iniciais --sim` → enviar cada password por canal privado → o condómino entra e escolhe a sua → `ativar`.
