/**
 * Avisos de Atraso · envio por email via EmailJS + registo de prova
 * ------------------------------------------------------------------
 * Semi-automático: o admin abre a página, seleciona os condóminos em atraso
 * (com email) e envia. Os avisos saem via EmailJS. Cada envio é registado no
 * Firestore (coleção 'avisosAtraso') como prova de que foi avisado.
 * v02.32 · cada aviso fica também como mensagem na conta do condómino (comunicações),
 *          com o texto, e o registo guarda o texto; envios repetidos no mesmo mês já não se sobrepõem.
 *
 * Só envia para condóminos:
 *   - com quotas em atraso (via em-aberto.quotasAtrasoTotal · v2.15 inclui anos anteriores)
 *   - COM email (quem não tem email é excluído)
 *
 * EmailJS · chaves públicas do lado do cliente (por design):
 */
const EMAILJS_PUBLIC_KEY = 'jl5l6-RDNB8FWHpWc';
const EMAILJS_SERVICE_ID = 'service_nvaamhr';
const EMAILJS_TEMPLATE_ID = 'template_dd9tudp';

import * as store from '../store/local-store.js';
import * as emAberto from './em-aberto.js';
import * as comunicacoes from './comunicacoes.js';
import { formatMoney, currentMonthRef } from '../utils/format.js';

let emailjsPronto = false;

async function garantirEmailJS() {
  if (emailjsPronto && window.emailjs) return;
  if (!window.emailjs) {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Não foi possível carregar o EmailJS (verifica a ligação).'));
      document.head.appendChild(s);
    });
  }
  window.emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
  emailjsPronto = true;
}

/**
 * Lista de condóminos em atraso, cruzada com o email do tenant.
 * @returns {Promise<Array>} [{ tenantId, nome, fracao, email, temEmail, totalEmFalta, valorFormatado }]
 */
export async function listarParaAviso() {
  const atrasos = await emAberto.quotasAtrasoTotal();
  const tenants = await store.listDocs('tenants');
  const mapaTenant = {};
  tenants.forEach(t => { mapaTenant[t.id] = t; });

  return atrasos.map(a => {
    const t = mapaTenant[a.tenantId] || {};
    const email = (t.email || '').trim();
    const ant = antiguidade(a);
    return {
      diasAtraso: ant.dias,
      nivel: ant.nivel,
      tenantId: a.tenantId,
      nome: a.tenantName,
      fracao: a.fraction,
      email,
      temEmail: !!email,
      totalEmFalta: a.totalEmFalta,
      valorFormatado: formatMoney(a.totalEmFalta),
    };
  });
}

/**
 * Conjunto de tenantIds já avisados no mês corrente (evita duplicados).
 */
export async function jaAvisadosEsteMes() {
  const mes = currentMonthRef();
  const registos = await store.listDocs('avisosAtraso');
  const set = new Set();
  registos.forEach(r => { if (r.mes === mes) set.add(r.tenantId); });
  return set;
}

/**
 * Envia o aviso a UM condómino e regista a prova.
 */
export async function enviarAviso(item, operatorName) {
  if (!item.temEmail) throw new Error('Condómino sem email.');
  await garantirEmailJS();

  const params = {
    email_destino: item.email,
    nome: item.nome,
    fracao: item.fracao || '',
    valor_atraso: item.valorFormatado,
    // v03.01 · texto completo conforme a antiguidade (o modelo do EmailJS pode usar {{mensagem}})
    mensagem: textoAviso(item).mensagem,
  };
  await window.emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, params);

  const agora = Date.now();
  const mes = currentMonthRef();
  const { assunto, mensagem } = textoAviso(item, agora);
  // guardar na conta do condómino (falhar aqui não desfaz o email já enviado)
  let comunicacaoId = null;
  try {
    const com = await comunicacoes.criarPorAdmin({
      tipo: 'individual', tenantId: item.tenantId, assunto, mensagem,
      origem: 'aviso-atraso', enviadoPorEmail: item.email,
    }, operatorName);
    comunicacaoId = com?.id || null;
  } catch (e) { console.warn('[avisos] mensagem no portal falhou:', e?.message || e); }

  const registo = {
    id: `aviso_${item.tenantId}_${agora}`,
    tenantId: item.tenantId,
    tenantNome: item.nome,
    fracao: item.fracao || '',
    email: item.email,
    valorEmFalta_centimos: item.totalEmFalta,
    mes,
    assunto,
    mensagem,
    comunicacaoId,
    enviadoEm: agora,
    enviadoPor: operatorName || null,
  };
  await store.setDoc('avisosAtraso', registo);
  return registo;
}

/**
 * v03.01 · Email automático ao emitir um recibo (sem anexo · o PDF está em Conta, no portal).
 * Usa o serviço EmailJS dos avisos com o modelo `meta/condominio.emailjsTemplateRecibo`.
 * Regista no recibo quando e para onde foi enviado.
 */
export async function enviarEmailRecibo(recibo, tenant, templateId, formaTexto = '') {
  const email = (tenant?.email || '').trim();
  if (!email) throw new Error('O condómino não tem email registado.');
  if (!templateId) throw new Error('Falta o Template ID do EmailJS dos recibos (Definições do condomínio).');
  await garantirEmailJS();
  const [y, m, d] = String(recibo.data || '').split('-');
  await window.emailjs.send(EMAILJS_SERVICE_ID, templateId, {
    email_destino: email,
    nome: recibo.tenantName || tenant?.name || '',
    fracao: recibo.fraction || tenant?.fraction || '',
    numero: recibo.recibo_numero || '',
    valor: formatMoney(recibo.valor_centimos || 0),
    descricao: recibo.descricao || '',
    forma: formaTexto,
    data: d ? `${d}/${m}/${y}` : '',
  });
  const atual = await store.getDoc('receipts', recibo.id);
  if (atual) await store.setDoc('receipts', { ...atual, emailEnviadoEm: Date.now(), emailEnviadoPara: email });
  return email;
}

/** Texto do aviso como fica guardado (o email usa o modelo do EmailJS com os mesmos dados). */
/**
 * v03.01 · Há quanto tempo está em atraso (desde o dia 8 do mês mais antigo em falta).
 * Dívidas de anos anteriores sem meses conhecidos contam como mais de 90 dias.
 * nivel: 'lembrete' (até 30 dias) · 'aviso' (31 a 90) · 'formal' (mais de 90)
 */
export function antiguidade(a, hoje = new Date()) {
  const refs = [...(a.mesesFaltaRef || [])].filter(Boolean).sort();
  const anoAtual = hoje.getFullYear();
  // anos anteriores sem meses conhecidos (ex.: dívida de 2025 registada à mão) → mais de 90 dias
  const antigos = Object.keys(a.porAno || {}).some(k => k === 'anterior' || (Number(k) < anoAtual && !refs.some(r => r.startsWith(k))));
  let dias = 0;
  if (refs.length) {
    const [y, m] = refs[0].split('-').map(Number);
    dias = Math.max(0, Math.floor((hoje - new Date(y, m - 1, 8)) / 86400000));
  }
  if (antigos && dias < 91) dias = Math.max(dias, 91);
  return { dias, nivel: dias > 90 ? 'formal' : dias > 30 ? 'aviso' : 'lembrete' };
}

export const NIVEL_AVISO = { lembrete: 'Lembrete', aviso: 'Aviso', formal: 'Aviso formal' };

export function textoAviso(item, quando = Date.now()) {
  const dia = new Date(quando).toLocaleDateString('pt-PT');
  const valor = item.valorFormatado || formatMoney(item.totalEmFalta || item.valorEmFalta_centimos || 0);
  const nivel = item.nivel || 'lembrete';
  const fr = item.fracao || '';
  const corpo = {
    lembrete: `Lembramos que, a ${dia}, a fração ${fr} tem ${valor} de quotas por pagar. Pode ter passado despercebido.\n\n`
      + `Pode ver o detalhe e o IBAN em Conta, no portal. Se já fez o pagamento, responda a esta mensagem para o confirmarmos.`,
    aviso: `A ${dia}, a fração ${fr} tem ${valor} de quotas em atraso há mais de um mês.\n\n`
      + `Pedimos que regularize até ao fim do mês ou que nos contacte para combinarmos a forma de pagamento. O detalhe está em Conta, no portal.`,
    formal: `A ${dia}, a fração ${fr} tem ${valor} em atraso há mais de três meses (inclui valores de anos anteriores, se houver).\n\n`
      + `Pedimos a regularização com urgência. Se precisar, podemos combinar um acordo de pagamento em prestações; responda a esta mensagem.\n\n`
      + `Os valores em atraso constam das contas apresentadas na assembleia de condóminos.`,
  }[nivel] || '';
  return {
    assunto: `${NIVEL_AVISO[nivel] || 'Aviso'} de quotas em atraso${fr ? ' · ' + fr : ''}`,
    mensagem: `Olá ${item.nome || ''},\n\n${corpo}\n\n`
      + `Este aviso foi enviado também por email${item.email ? ' para ' + item.email : ''}.\n\nAdministração do Condomínio AR24`,
  };
}

/**
 * v02.32 · Avisos enviados antes desta versão (sem mensagem no portal): cria a mensagem
 * na conta de cada condómino com a data original. Idempotente.
 */
export async function registarAntigosNoPortal(operatorName) {
  const registos = (await store.listDocs('avisosAtraso')).filter(r => !r.comunicacaoId && r.tenantId);
  let feitos = 0;
  for (const r of registos.sort((a, b) => (a.enviadoEm || 0) - (b.enviadoEm || 0))) {
    const item = { nome: r.tenantNome, fracao: r.fracao, email: r.email, valorEmFalta_centimos: r.valorEmFalta_centimos };
    const { assunto, mensagem } = r.mensagem ? r : textoAviso(item, r.enviadoEm || Date.now());
    const com = await comunicacoes.criarPorAdmin({
      tipo: 'individual', tenantId: r.tenantId, assunto, mensagem,
      origem: 'aviso-atraso', enviadoPorEmail: r.email,
      criadoEm: Number.isFinite(r.enviadoEm) ? r.enviadoEm : undefined,
    }, r.enviadoPor || operatorName);
    await store.setDoc('avisosAtraso', { ...r, assunto, mensagem, comunicacaoId: com?.id || null });
    feitos++;
  }
  return feitos;
}

/**
 * Histórico de avisos enviados (prova), mais recentes primeiro.
 */
export async function historicoAvisos() {
  const registos = await store.listDocs('avisosAtraso');
  registos.sort((a, b) => (b.enviadoEm || 0) - (a.enviadoEm || 0));
  return registos;
}
