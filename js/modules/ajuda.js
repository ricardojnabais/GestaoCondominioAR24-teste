/**
 * v03.03 · Assistente de ajuda (sem IA): perguntas frequentes por perfil e pesquisa.
 * As respostas são textos fixos revistos pela administração — nunca inventam.
 * Sem dados pessoais e sem pedidos para fora da app.
 *
 * Cada pergunta: { id, p (pergunta), r (resposta; linhas separadas por \n), palavras, rota?, botao? , destaque? }
 */

export const PERGUNTAS = {
  condomino: [
    { id: 'c-pagar', destaque: true, p: 'Como pago a quota?',
      r: 'Faça uma transferência para o IBAN do condomínio até ao dia 8 de cada mês.\nO IBAN está no Início, no cartão "Próximo pagamento", com o botão Copiar.\nNa descrição da transferência indique a sua fração e o mês.',
      palavras: 'pagar pagamento quota transferencia iban mensalidade mbway numerario prazo dia 8', rota: 'condomino/home', botao: 'Ver o IBAN no Início' },
    { id: 'c-recibo', destaque: true, p: 'Onde está o meu recibo?',
      r: 'Todos os seus recibos estão em Conta, no separador Recibos. Toque num recibo para o descarregar em PDF.\nO recibo aparece depois de a administração registar o pagamento.',
      palavras: 'recibo recibos pdf descarregar comprovativo fatura download', rota: 'condomino/conta', botao: 'Abrir Conta' },
    { id: 'c-registo', destaque: true, p: 'Já paguei mas ainda aparece em falta',
      r: 'A administração regista os pagamentos quando os confirma no extrato do banco, o que pode levar alguns dias.\nSe já passou mais de uma semana, envie uma mensagem à administração com a data da transferência.',
      palavras: 'paguei pago falta atraso aparece nao registado transferencia confirmar demora', rota: 'condomino/comunicacoes', botao: 'Falar com a administração' },
    { id: 'c-atraso', p: 'Porque tenho um valor em atraso?',
      r: 'No Início, o cartão da sua situação mostra o total em atraso e o que inclui: quotas do ano, quotas de anos anteriores ou prestações de obras (por exemplo, a reparação do elevador).\nO detalhe mês a mês está em Conta.',
      palavras: 'atraso divida devo deve em falta vermelho valor anos anteriores elevador prestacao', rota: 'condomino/conta', botao: 'Ver o detalhe em Conta' },
    { id: 'c-pendente', destaque: true, p: 'O que quer dizer "pendente de aprovação na assembleia"?',
      r: 'Em janeiro, até a assembleia aprovar o orçamento do ano, a quota é igual à do ano anterior.\nQuando a assembleia aprovar, a quota pode mudar; a decisão diz se conta desde janeiro ou a partir de um mês.',
      palavras: 'pendente aprovacao assembleia provisoria quota nova janeiro orcamento aumento', rota: 'condomino/assembleia', botao: 'Ver Assembleia' },
    { id: 'c-prestacoes', p: 'Posso pagar em prestações?',
      r: 'Sim, se tiver valores em atraso pode pedir um acordo de pagamento à administração. Envie uma mensagem a propor o número de prestações.\nDepois de aprovado, o acordo aparece em Conta.',
      palavras: 'prestacoes acordo pagar aos poucos parcelas dividir plano', rota: 'condomino/comunicacoes', botao: 'Falar com a administração' },
    { id: 'c-varios', p: 'Posso pagar vários meses de uma vez?',
      r: 'Sim. Transfira o valor dos meses que quer pagar e indique-os na descrição (por exemplo "3.º Dto jan-jun"). Fica um só recibo com todos os meses.',
      palavras: 'varios meses adiantado semestre ano inteiro antecipar', rota: 'condomino/home', botao: 'Ver o IBAN' },
    { id: 'c-contas', p: 'Onde vejo as contas do prédio?',
      r: 'Em Prédio: receitas, despesas, quanto do orçamento já foi gasto (por rúbrica) e o saldo do banco.\nOs valores de 2026 contam desde 27/05/2026, quando a gestão passou para a app.',
      palavras: 'contas predio despesas receitas saldo banco orcamento gasto transparencia rubrica', rota: 'condomino/contas', botao: 'Abrir Prédio' },
    { id: 'c-assembleia', p: 'Quando é a próxima assembleia?',
      r: 'Em Assembleia aparece a data quando estiver marcada, com a ordem de trabalhos e o botão "Adicionar ao calendário". Também pode ler as atas das assembleias anteriores.',
      palavras: 'assembleia reuniao condominos data ata ordem trabalhos convocatoria calendario votar proxima', rota: 'condomino/assembleia', botao: 'Abrir Assembleia' },
    { id: 'c-mensagem', destaque: true, p: 'Como falo com a administração?',
      r: 'Toque no ícone das mensagens (canto superior direito) e depois em "+ Nova mensagem". Pode reportar um problema ou deixar uma sugestão; a resposta aparece no mesmo sítio.',
      palavras: 'mensagem falar contacto administracao problema avaria sugestao queixa reclamacao email', rota: 'condomino/comunicacoes', botao: 'Abrir mensagens' },
    { id: 'c-avaria', p: 'Como reporto uma avaria no prédio?',
      r: 'Em mensagens, toque em "+ Nova mensagem", escolha "Problema" e indique o local e, se possível, uma descrição clara. Em caso de urgência (água, gás, elevador com pessoas), ligue também para a administração.',
      palavras: 'avaria elevador luz agua infiltracao porta garagem limpeza problema estragado', rota: 'condomino/comunicacoes', botao: 'Reportar um problema' },
    { id: 'c-password', p: 'Como mudo a palavra-passe?',
      r: 'Em Eu, toque em "Alterar Password". Se se esqueceu da palavra-passe, na página de entrada toque em "Esqueci-me da palavra-passe" e siga o email que recebe.',
      palavras: 'password palavra passe senha mudar alterar esqueci entrar login acesso', rota: 'condomino/password', botao: 'Alterar a palavra-passe' },
    { id: 'c-entrar', p: 'Não consigo entrar na app',
      r: 'Confirme que usa o email registado no condomínio. Se não sabe a palavra-passe, use "Esqueci-me da palavra-passe" na página de entrada.\nSe mesmo assim não conseguir, peça ajuda à administração por email ou telefone.',
      palavras: 'entrar login nao consigo bloqueado acesso conta erro email', rota: '', botao: '' },
    { id: 'c-seguro', p: 'Porque tenho um ponto vermelho no "Eu"?',
      r: 'O ponto vermelho indica que falta o seguro da sua fração ou que está perto de terminar. O seguro contra incêndio é obrigatório.\nEm Eu, no cartão "Seguro da minha casa", indique a seguradora, a apólice e a validade.',
      palavras: 'seguro ponto vermelho apolice incendio validade casa obrigatorio', rota: 'condomino/dados', botao: 'Abrir Eu' },
    { id: 'c-telefone', p: 'Como atualizo o meu telefone ou email?',
      r: 'O telefone muda-se em Eu, no cartão "Telefone de Contacto". Para mudar o email de acesso, peça à administração.',
      palavras: 'telefone email contacto atualizar mudar dados pessoais morada', rota: 'condomino/dados', botao: 'Abrir Eu' },
    { id: 'c-app', p: 'Posso instalar a app no telemóvel?',
      r: 'Sim. No iPhone, abra a app no Safari, toque em Partilhar e "Adicionar ao ecrã principal". No Android, no Chrome, toque no menu ⋮ e "Instalar app" ou "Adicionar ao ecrã principal".',
      palavras: 'instalar telemovel iphone android ecra principal icone app atalho', rota: '', botao: '' },
    { id: 'c-versao', p: 'A app parece antiga ou não atualiza',
      r: 'Feche a app por completo e volte a abri-la. No computador, carregue em Ctrl+F5. A versão aparece no menu.',
      palavras: 'atualizar versao antiga nao atualiza erro lento cache recarregar', rota: '', botao: '' },
  ],

  admin: [
    { id: 'a-registar', destaque: true, p: 'Como registo um pagamento?',
      r: 'Botão + (telemóvel) ou "+ Pagamento" em Quotas ou Recibos. Escolha o condómino, o tipo, os meses e o valor. Indique a forma de pagamento.\nPara juntar meses de dois anos (ex.: dez + jan), escolha o mês, mude o ano e escolha o seguinte.',
      palavras: 'registar pagamento recibo emitir quota receber transferencia mes ano', rota: 'admin/recibos', botao: 'Abrir Recibos' },
    { id: 'a-cancelar', p: 'Como cancelo um recibo errado?',
      r: 'Em Recibos, abra o recibo e use "Cancelar". Antes de confirmar, a app mostra o que volta a ficar em falta. O recibo não se apaga: fica marcado CANCELADO e é emitido um estorno.',
      palavras: 'cancelar anular recibo errado estorno engano duplicado', rota: 'admin/recibos', botao: 'Abrir Recibos' },
    { id: 'a-duplicado', p: 'A app avisa de um possível duplicado',
      r: 'Aparece quando o mesmo condómino já tem um recibo do mesmo valor nos 10 dias anteriores ou seguintes. Se for outra transferência, confirme; se for a mesma, cancele.',
      palavras: 'duplicado repetido aviso mesmo valor', rota: 'admin/recibos', botao: 'Abrir Recibos' },
    { id: 'a-avisos', destaque: true, p: 'Como envio avisos de atraso?',
      r: 'Em Avisos de atraso, escolha os condóminos e carregue em Enviar. Os emails saem logo e o texto fica também na conta do condómino.\nO texto muda com o atraso: lembrete (até 30 dias), aviso (31 a 90) e aviso formal (mais de 90 ou anos anteriores).',
      palavras: 'aviso avisos atraso email lembrete cobrar divida enviar', rota: 'admin/avisos', botao: 'Abrir Avisos' },
    { id: 'a-acordo', p: 'Como crio um acordo de pagamento?',
      r: 'Em Planos e acordos, separador "Acordos de pagamento". O acordo junta as dívidas e reparte-as em prestações; enquanto o condómino cumprir, deixam de contar como atraso.',
      palavras: 'acordo prestacoes divida plano dividir', rota: 'admin/acordos', botao: 'Abrir Acordos' },
    { id: 'a-despesa', p: 'Como registo uma despesa?',
      r: 'Em Despesas, botão "+ Despesa". Indique a rúbrica, o fornecedor, o documento e o valor. Notas de crédito registam-se aqui também.',
      palavras: 'despesa fatura fornecedor pagar rubrica nota credito', rota: 'admin/despesas', botao: 'Abrir Despesas' },
    { id: 'a-fecho', destaque: true, p: 'Como faço o fecho do ano?',
      r: '1) Em Situação bancária, registe o saldo do BPI a 31/12 (à ordem e poupança).\n2) Em Fecho do exercício, veja as verificações e feche.\n3) Faça a cópia de segurança.\nAs quotas do ano novo ficam iguais às do ano anterior, pendentes de aprovação na assembleia.',
      palavras: 'fecho fechar ano exercicio contas 31 dezembro saldo backup', rota: 'admin/fecho', botao: 'Abrir Fecho' },
    { id: 'a-provisorias', p: 'Como mudo as quotas depois da assembleia?',
      r: 'Em Orçamento, aprove o orçamento do ano e escolha se a quota nova conta desde janeiro (retroativa) ou a partir de um mês. Até lá, as quotas são as do ano anterior. As quotas nunca descem.',
      palavras: 'quotas nova orcamento aprovar assembleia retroativo aumento provisoria', rota: 'admin/orcamento', botao: 'Abrir Orçamento' },
    { id: 'a-backup', p: 'Como faço uma cópia de segurança?',
      r: 'Em "Cópia de segurança / importar", descarregue a cópia. Guarde-a num sítio seguro: tem dados pessoais dos condóminos.',
      palavras: 'backup copia seguranca exportar guardar importar', rota: 'admin/importar-dados', botao: 'Abrir Cópia de segurança' },
    { id: 'a-condomino', p: 'Como dou acesso ao portal a um condómino?',
      r: 'As contas criam-se com o script tools/contas-condominos.mjs (comando criar). O condómino escolhe a palavra-passe com "Esqueci-me da palavra-passe". Em Condóminos pode enviar a reposição da palavra-passe.',
      palavras: 'acesso conta portal criar condomino password reposicao novo morador', rota: 'admin/condominos', botao: 'Abrir Condóminos' },
    { id: 'a-portal', p: 'O portal dos condóminos não mostra os números atuais',
      r: 'Os números do portal atualizam-se quando abre o Início do admin. Abra o Início depois de registar pagamentos ou despesas.',
      palavras: 'portal desatualizado numeros resumo publicar atualizar condominos', rota: 'admin/home', botao: 'Abrir Início' },
    { id: 'a-email-recibo', p: 'Como envio o recibo por email?',
      r: 'Depois de emitir, use "Enviar por email (com PDF)": o PDF é descarregado e o seu email abre preenchido; anexe o PDF e envie. O recibo também fica logo em Conta, no portal do condómino.',
      palavras: 'email recibo enviar pdf anexo', rota: 'admin/recibos', botao: 'Abrir Recibos' },
  ],
};

/** minúsculas, sem acentos nem pontuação */
export function normalizar(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const VAZIAS = new Set('a o as os um uma de da do das dos e em no na nos nas por para com que como onde quando porque qual quais eu me meu minha o que se ja nao sim ao aos tem ter esta estou ha mais'.split(' '));

/** Pesquisa por palavras: devolve as perguntas ordenadas por relevância (máx. `n`). */
export function pesquisar(texto, perfil = 'condomino', n = 5) {
  const lista = PERGUNTAS[perfil] || [];
  const termos = normalizar(texto).split(' ').filter(t => t.length > 2 && !VAZIAS.has(t));
  if (!termos.length) return [];
  return lista.map(q => {
    const titulo = normalizar(q.p), chaves = normalizar(q.palavras), corpo = normalizar(q.r);
    let pts = 0;
    for (const t of termos) {
      const raiz = t.length > 5 ? t.slice(0, t.length - 2) : t;   // pagar/pagamento, recibo/recibos
      if (titulo.includes(raiz)) pts += 3;
      if (chaves.includes(raiz)) pts += 2;
      else if (corpo.includes(raiz)) pts += 1;
    }
    return { q, pts };
  // com várias palavras, exige mais do que uma coincidência fraca
  }).filter(x => x.pts >= (termos.length > 1 ? 3 : 2)).sort((a, b) => b.pts - a.pts).slice(0, n).map(x => x.q);
}

export function destaques(perfil = 'condomino') {
  return (PERGUNTAS[perfil] || []).filter(q => q.destaque);
}
