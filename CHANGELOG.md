# Changelog · AR24

Cada versão indica se mexeu em **regras** (Firestore), **autenticação** ou **dados pessoais**.

## v03.03 · 28/12/2026 (teste)
- **Correção · A minha conta (portal):** o seletor de ano mostra todos os anos desde 2025 (ano anterior ao início da gestão) até ao ano atual. Antes mostrava só o ano escolhido e o anterior: depois de escolher 2026 já não se conseguia voltar a 2027.
- **Ajuda (assistente sem IA):** página `admin/ajuda` e `condomino/ajuda` com perguntas frequentes por perfil (17 condómino, 12 admin), pesquisa por palavras (sem acentos, plurais) e botão para a página certa. Respostas fixas escritas e revistas — não inventam, sem dados pessoais nem pedidos para fora da app (`js/modules/ajuda.js`, `js/ui/ajuda.js`).
- Portal: botão "?" ao lado das mensagens em todas as páginas (no PC, na barra de topo); a página Conta passa a ter também o atalho das mensagens. Admin: "Ajuda" no menu.
- Sem resposta, o condómino pode "Enviar a pergunta à administração": cria uma mensagem do tipo novo `pergunta` (❓), visível em Comunicações (filtro "Pergunta (Ajuda)"). Regras do Firestore sem alterações (o tipo não é validado nas regras).

## v03.02 · 28/12/2026
- **Email automático do recibo:** ao emitir, a app envia logo ao condómino o email do recibo (texto de "Template de Email para Recibos", novo campo {forma}), sem anexo — o PDF está em Conta, no portal. Usa o modelo EmailJS dos avisos, que passa a receber `assunto` e `mensagem` (o modelo tem de usar {{assunto}} e {{mensagem}}). Liga-se com a caixa "Enviar este email automaticamente" em Dados do condomínio (`meta/condominio.emailReciboAutomatico`). Na janela de pagamento, caixa "Enviar email ao condómino" marcada por defeito. Registo no recibo: `emailEnviadoEm`, `emailEnviadoPara`. Uma falha no envio não desfaz o recibo. Texto padrão deixa de dizer "Junto envio" e indica o PDF no portal.
- Sem alteração de regras do Firestore.

## v03.01 · V3 (em teste desde 24/12/2026; produção logo após o fecho de 2026)
- **Cores (28/12):** um só tom por estado, com texto legível (contraste ≥4,5:1): em dia #047857, pendente #92400E/#D97706, em atraso #B91C1C/#DC2626. Gráficos: entradas #0F8A7A, saídas #C2410C, saldo no azul da app; o vermelho fica só para problemas. Saídas de dinheiro nos movimentos e no banco em laranja-tijolo.
- **Registo de pagamento:** forma de pagamento (transferência, MB Way, numerário, cheque) e referência opcional, no recibo PDF e na lista de Recibos; meses de dois anos no mesmo recibo (ex.: dez 2026 + jan 2027); aviso de possível duplicado (mesmo condómino e valor, até 10 dias).
- **Cancelar recibo:** antes de confirmar mostra o que volta a ficar em falta (meses, prestações, dívidas, saldo a favor).
- **Depois de emitir:** "Enviar por email (com PDF)" descarrega o PDF e abre o email preenchido num só passo.
- **Avisos de atraso:** barra de antiguidade (até 30 dias, 31 a 90, mais de 90) e texto conforme o atraso: lembrete, aviso, aviso formal (com proposta de acordo de pagamento). O email recebe também o parâmetro `mensagem` com o texto completo.
- Sem alteração de regras do Firestore. Recibos novos guardam `formaPagamento` e `referenciaPagamento` (só o admin escreve recibos).
- **Regra permanente das quotas a 1 de janeiro (decisão do Ricardo, 26/12):** enquanto a assembleia não aprovar o orçamento do ano, a quota de cada fração é a do ano anterior, marcada como pendente de aprovação. É aplicada sozinha ao abrir o Início do admin e ao fechar o exercício (o fecho deixa de bloquear por falta de quotas do ano seguinte e deixa de haver o botão "Usar quotas … como provisórias"). Quotas e portal dizem "pendente de aprovação na assembleia". Ao aprovar o orçamento, mantém-se a escolha retroativa a janeiro ou a partir de um mês.
- **Valores em atraso iguais no admin e no portal (26/12):** o Início do admin divide sempre em "quotas" (do ano e de anos anteriores) e "planos" (ex.: 346,95 € = quotas 185,00 € + planos 161,95 €); "Precisa de atenção" diz "Quotas em atraso". Ao publicar o resumo, cada condómino recebe na sua cópia privada (`meta/quotasAAAA_{id}`, que só ele e o admin leem; regras sem alterações) o total e o detalhe do que está em atraso. O portal mostra o mesmo total do admin com a lista (quotas de 2025, prestações da reparação do elevador…).
- **Situação bancária:** sai o cartão azul repetido; ficam as contas BPI e uma linha com saldo inicial, entradas, saídas e saldo atual (com a nota "desde 27/05/2026").
- **Início do admin:** saem os "Atalhos" (o registo de pagamento fica no botão + e nos cabeçalhos de Quotas e Recibos) e o indicador "Orçamento · despesas", que repetia o medidor.
- **Visual "vidro claro"** em toda a app (`js/ui/shell.js` + secção V3 de `styles/main.css`): fundo claro com manchas suaves, cabeçalho e barras em vidro (cartões opacos com "Reduzir transparência").
  - **Admin no PC:** menu lateral fixo com pesquisa (⌘K/Ctrl+K), grupos, sessão e versão; cabeçalho azul antigo deixa de aparecer.
  - **Admin no telemóvel:** barra inferior Início · Quotas · Despesas · Recibos · Mais (menu completo em folha de baixo) e botão + (Registar pagamento).
  - **Portal:** barra inferior Início · Conta · Prédio · Assembleia · Eu e atalho de Mensagens com contador.
  - O ☰ passa a abrir o menu em todas as páginas (antes, nalgumas, voltava ao Início).
- **Menu sem duplicações:** "Planos e acordos" (separadores Planos de obras / Acordos) e "Despesas" (separadores Despesas / Mapa mensal); removidos "Em aberto" (já no Início, Avisos e Quotas), "Ir para" do Início (repetia o menu) e as rotas escondidas `admin/consultar`, `admin/definicoes` e `condomino/recibos`.
- **Desempenho (fase B):** cada página carrega só quando é aberta (o portal deixa de carregar o código do admin). 1.ª abertura medida: 7,7 s → ~2,6 s (telemóvel lento simulado).
- **Avisos e confirmações da app** (`js/ui/dialogo.js`) em vez das janelas do browser (alert/confirm/prompt, 156 sítios): mesmo visual, teclado (Enter/Esc), botão vermelho em ações destrutivas, texto sempre como texto (nunca HTML).
- **Início do admin** sem a faixa azul antiga; **ecrã de entrada** em vidro claro; **Início do portal** com "A sua situação" (anel x/12 quotas do ano pagas) e "Último recibo".
- Títulos iguais nos separadores ("Planos e acordos", "Despesas"); valores da lista de despesas sem vermelho em todos; nomes de rúbrica/fornecedor/documento escapados na lista de despesas (regra 6).
- **RGPD:** a coleção `users` do login antigo é apagada ao abrir o Início do admin (`sincronizarPrivacidade`); `js/modules/utilizadores.js` removido; a ficha do condómino mostra o último acesso ao portal. Script: comandos `desativar`/`reativar` do acesso ao portal.
- **Portal no computador (≥ 1100 px):** navegação numa barra de topo em vidro (logótipo, separadores, Mensagens com contador) em vez da barra inferior, que tapava conteúdo; Início em grelha (As minhas quotas | Orçamento cumprido completo com rúbricas; Conta bancária a toda a largura com o gráfico ao lado). No telemóvel fica igual.
- **Início do portal com 3 widgets (26/12, pedido do Ricardo):** (1) As minhas quotas — situação x/12, último recibo e próximo pagamento com IBAN; (2) Orçamento cumprido em versão compacta (medidor + orçamentado/gasto/por gastar, "Ver por rúbrica" → Prédio); (3) Conta bancária do condomínio — saldo, evolução mensal e receitas/despesas do ano. Saem do Início a assembleia, a mensagem nova (fica o contador no topo) e o aviso de seguro (fica em Eu, com ponto vermelho no botão "Eu" da barra quando a apólice falta, está a expirar ou expirou).
- **Portal sem redundância (26/12):** o Início mostra só o que precisa de atenção — A sua situação (com o último recibo), Próximo pagamento, e só quando existem: mensagem nova, assembleia e aviso de seguro em falta/a expirar. Saíram os 4 atalhos (repetiam a barra inferior), o cartão de mensagens vazio, o cartão de seguros completo (está em Eu e Prédio) e o Orçamento cumprido (passou para Prédio, onde substitui os blocos "execução" e "rúbricas", que mostravam o mesmo). Atalho de Mensagens com contador no topo; "Terminar sessão" passou para Eu. Cabeçalho com logótipo e botão "casa" deixam de se repetir em cada página (portal e admin no telemóvel); versão no menu "Mais".
- Não mexe em regras Firestore nem na estrutura dos dados (igual à v02.33); dados pessoais: só remoção da coleção antiga.

## v02.33 · 24/12/2026
- **Desempenho (fase A):** ExcelJS e jsPDF (1,4 MB) deixam de carregar ao abrir a app; carregam só ao exportar Excel/PDF (`js/utils/vendor.js`). Service worker passa a *cache-first* por versão (abre sem ir ao GitHub; versão nova continua a substituir tudo). Letra Plus Jakarta Sans guardada na app (sem Google Fonts; Allura, que não era usada, removida). Imagens PNG otimizadas sem perda.
- Não mexe em regras, autenticação nem dados pessoais.

## v02.32 · 23/12/2026
- **Notificações push removidas** (decisão do Ricardo a 23/12): página e menu "Notificações push", `js/modules/push.js`, recetor no `sw.js`; em produção, a API da Vercel (`api/`, `vercel.json`), que estava desligada desde a v2.28.42.
- **Avisos de atraso ficam no histórico do condómino:** cada aviso enviado por email passa a criar também uma mensagem na conta do condómino (Fale com a Administração), com o texto; o registo da administração guarda o texto ("Ver texto") e envios repetidos no mesmo mês já não se sobrepõem. Botão "Guardar no portal" para os avisos antigos (ficam concluídos, com a data original).
- Regras/dados: comunicações ganham `origem` e `enviadoPorEmail` (escritos só pelo admin; o condómino continua só a poder alterar respostas/lidoPor/estado). Sem alteração a firestore.rules. Sem dados pessoais no código.

## v02.31 · 22/12/2026
- Ecrã de entrada: texto de ajuda passa a indicar "Esqueci-me da palavra-passe" (já não há password enviada pela administração); mensagem de erro sem "aqui em baixo".
- Não mexe em regras, autenticação nem dados pessoais (só textos).

## v02.30 · 22/12/2026
- **Autenticação (regra 2):** removidos os caminhos antigos que punham a password igual ao NIF — página escondida `admin/utilizadores` ("Repor password = NIF"), criação de acesso com NIF ao gravar um condómino novo e funções `criarConta`/`reporPassword`/`definirPassword`/migrações da coleção `users` antiga.
- Contas do portal passam a gerir-se só no Firebase Auth com `tools/contas-condominos.mjs`: novo comando `bloquear` (quem nunca mudou fica com password aleatória que ninguém conhece) e `criar` (condómino novo, sem password conhecida). O condómino escolhe a password com "Esqueci-me da palavra-passe" ou com o botão "Enviar reposição de password" da ficha (mantém-se).
- Ecrã de entrada: quando a password falha, indica "Esqueci-me da palavra-passe".
- Não mexe em regras Firestore nem em dados pessoais.

## v02.29 · 21/12/2026
- Nova numeração: junta as versões v2.28.0 a v2.28.45 (pagamentos combinados e acordos, seguros, assembleia, regras Firestore v4 e segurança, painéis com movimento, gráfico do saldo e Orçamento cumprido). Sem alterações de código além do número. Numeração nova: vXX.YY (próxima v02.30; a V3 começa em v03.01).

## v2.28.45 · 21/12/2026
- Novo cartão "Orçamento AAAA cumprido" no Início do admin e no Início do portal: medidor circular em segmentos com a percentagem, o orçamentado, o gasto (ou recebido) e o que falta; passar o rato (ou tocar) numa linha — despesas, receitas ou cada rúbrica — mostra-a no medidor. Ponto preto = esperado até hoje. Cores: azul dentro do ritmo, âmbar a gastar mais depressa do que o ano avança, vermelho acima do orçado / não orçado.
- O portal usa só o resumo público já existente (números agregados, sem nomes). Não mexe em regras, autenticação nem dados pessoais.

## v2.28.44 · 21/12/2026
- Início do admin: volta o gráfico "Evolução do saldo bancário" (fim de cada mês), que tinha saído na v2.28.13; a linha desenha-se, a área aparece e o último saldo salta; dica com o saldo de cada mês.
- O mesmo movimento nos gráficos da Análise e das Contas do prédio (portal). Valores dos picos aparecem depois das barras.
- Não mexe em regras, autenticação nem dados pessoais.

## v2.28.43 · 21/12/2026
- Painéis (Início do admin e do portal) com movimento: cartões entram em sequência, números contam até ao valor, barras crescem quando o gráfico aparece, medidores enchem, dica escura nas barras, cartões sobem ao passar o rato; esqueletos com a forma dos cartões enquanto carrega. Tudo desligado com "Reduzir movimento".
- Não mexe em regras, autenticação nem dados pessoais.

## v2.28.42 · 20/12/2026
- **Autenticação:** troca de password obrigatória imposta pelo servidor (claim `mustChangePassword`); página "Escolha a sua password" e estado "a aguardar ativação"; password inicial deixa de ser o NIF (aleatória, via `tools/contas-condominos.mjs`); mínimo de 10 caracteres; admin exige a claim `admin` (a lista de emails passa a conveniência).
- **Regras:** v4 — com a troca pendente o condómino só lê/atualiza o próprio registo; novo campo `passwordAlteradaEm` (escrito pelo condómino, lido pelo script). **Publicar na consola.**
- **Dados pessoais:** removidos do repositório e do histórico git os ficheiros com dados reais (`data/`, cópias antigas, scripts de importação); NIF, IBAN e email do condomínio só no Firestore; seeds com dados fictícios.
- Escape de HTML unificado (`js/utils/html.js`) nas páginas; API de notificações desligada até haver autenticação por token.

## v2.28.41 · 19/12/2026
- **Autenticação:** lista de administradores lida do servidor depois do login Google.

## v2.28.40 · 19/12/2026
- Portal: mensagens terminadas/antigas passam para o Histórico.

## v2.28.39 · 19/12/2026
- **Regras:** v3 em produção (privacidade passo 2). **Dados pessoais:** dívidas antigas e chave push em `meta/privado`; cópia das quotas por condómino.
