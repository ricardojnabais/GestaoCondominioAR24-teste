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
    return {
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

/** Texto do aviso como fica guardado (o email usa o modelo do EmailJS com os mesmos dados). */
export function textoAviso(item, quando = Date.now()) {
  const dia = new Date(quando).toLocaleDateString('pt-PT');
  const valor = item.valorFormatado || formatMoney(item.totalEmFalta || item.valorEmFalta_centimos || 0);
  return {
    assunto: `Aviso de quotas em atraso${item.fracao ? ' · ' + item.fracao : ''}`,
    mensagem: `Olá ${item.nome || ''},\n\n`
      + `A ${dia}, a fração ${item.fracao || ''} tinha ${valor} de quotas em atraso.\n\n`
      + `Pode ver o detalhe em Conta, no portal. Se já fez o pagamento, responda a esta mensagem para o confirmarmos.\n\n`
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
