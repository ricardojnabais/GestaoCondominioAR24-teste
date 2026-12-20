# Gestão do Condomínio AR24

Plataforma de gestão do **Condomínio Av. Amália Rodrigues, 24** (Amadora): quotas, recibos, despesas, banco, orçamento, fecho do exercício e portal do condómino.

## Stack

- HTML + CSS + JavaScript (ES Modules nativos, **sem build**).
- **Firebase Spark** (Firestore + Authentication).
- Alojamento em **GitHub Pages**. PWA com service worker (`sw.js`).

## Estrutura

```
index.html            Entrada da app
manifest.json, sw.js  PWA (instalação e cache)
styles/main.css       Estilos
assets/, vendor/      Ícones e bibliotecas (ExcelJS, jsPDF)
js/
  app.js              Arranque e rotas
  version.js          Versão (atualizar também sw.js · CACHE_VERSION)
  auth/               Login (admin Google / condómino)
  store/              Acesso a dados (Firestore; localStorage em testes locais)
  modules/            Regras de negócio (quotas, recibos, saldo, orçamento, fecho…)
  ui/                 Páginas e janelas (admin/ e condomino/)
  utils/              Formatação, extenso, data simulada (só no repositório de teste)
```

`js/store/firebase-config.js` é diferente em cada repositório (teste e produção) e **não deve ser substituído** ao publicar.

## Repositórios

- **Teste:** `GestaoCondominioAR24-teste` · validar novas versões. Aceita `?hoje=AAAA-MM-DD` para simular datas.
- **Produção:** `GestaoCondominioAR24`.

## Testar localmente

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```

## Publicar uma versão

1. Atualizar `js/version.js`, a linha de log em `js/app.js` e `CACHE_VERSION` em `sw.js`.
2. Validar no repositório de teste.
3. Copiar para produção (sem `js/store/firebase-config.js`).

## Segurança (obrigatório)

- **Sem dados pessoais no repositório** (é público): nomes, NIF, emails, telefones, IBAN, pagamentos, dívidas e apólices vivem só no Firestore. Seeds e testes usam dados fictícios (`Condómino Teste`, NIF `999999990`, `@example.com`).
- **Regras Firestore:** `firestore.rules` tem de ser igual ao publicado na consola (Firestore → Regras). Qualquer coleção ou campo novo atualiza as regras na mesma alteração.
- **Contas:** admin = Google + claim `admin`. Condóminos = password inicial aleatória (script `tools/contas-condominos.mjs`) e troca obrigatória imposta pelas regras (claim `mustChangePassword`).
- **Segredos** (chave de serviço, VAPID privada, `ADMIN_API_KEY`) só em variáveis de ambiente ou ficheiros fora do repositório.
- Texto vindo de pessoas é inserido com `escHtml()` (`js/utils/html.js`) ou `textContent`.
- Histórico de alterações em `CHANGELOG.md` (indica quando mexe em regras, autenticação ou dados pessoais).

Uso interno do Condomínio Amália Rodrigues 24.
