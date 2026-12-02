
/**
 * Quotas Ledger · v1.0.34
 *
 * PROBLEMA QUE RESOLVE
 * --------------------
 * Até à v1.0.33 a tabela de Quotas era DERIVADA dos recibos (via mesReferencia).
 * Os 64 recibos canónicos de 2026 misturavam meses de 2025 e 2026 e duplicavam
 * valores, pelo que o alinhamento partiu a contagem. O workaround (excluirDeContagem
 * em todos os canónicos) deixou a tabela VAZIA.
 *
 * NOVA ABORDAGEM
 * --------------
 * As quotas 2026 deixam de ser derivadas dos recibos. Passam a viver num
 * "ledger" explícito e forçado, guardado num único doc `meta/quotas2026`:
 *
 *   {
 *     id: 'quotas2026',
 *     ano: '2026',
 *     quotaMensal: { cond_01: 3200, ... },      // cêntimos (referência)
 *     pagamentos:  { cond_01: { '2026-05': 3200, ... }, ... }, // cêntimos por mês pago
 *     forcadoEm, origem
 *   }
 *
 * - Os 64 recibos canónicos ficam auditoria-only (numeração intacta, próximo = 65).
 * - A matriz inicial é forçada para coincidir EXACTAMENTE com a folha
 *   "Quotas 2026" do ficheiro de Contas (total recebido 2026 = 2.351,00 €).
 * - A partir de Junho/2026, cada novo recibo de quota (emitido pela app, nº 65+)
 *   actualiza este ledger. Pagamentos de meses em atraso entram como quota nova.
 *
 * Vantagem: nenhuma coleção nova (evita o checklist das 4 etapas e o bug v1.0.26).
 */

import * as store from '../store/local-store.js';

export const LEDGER_ID = 'quotas2026';   // ledger histórico (forçado) · mantido por compatibilidade
export const ANO = '2026';               // ano do ledger forçado · mantido por compatibilidade

/* v2.15 · LEDGER POR ANO
 * A partir de 2026, cada ano tem o seu ledger em `meta/quotas{ANO}`
 * (quotas2026, quotas2027, …). O ano é tirado do mês de referência
 * ('2027-01' → quotas2027). Anos anteriores a 2026 continuam no cálculo
 * legado por recibos (valorPagoNoMes devolve null).
 */
export const ANO_LEDGER_MIN = 2026;

/** Id do doc do ledger de um ano ('2027' → 'quotas2027'). */
export function ledgerIdDoAno(ano) { return `quotas${ano}`; }

/** O ano (string) usa ledger? */
export function anoTemLedger(ano) { return Number(ano) >= ANO_LEDGER_MIN; }

/** Agrupa meses 'YYYY-MM' por ano, só anos com ledger. → { '2026': [...], '2027': [...] } */
function agruparPorAno(meses) {
  const out = {};
  for (const m of (meses || [])) {
    if (!m || m.length < 7) continue;
    const a = m.slice(0, 4);
    if (!anoTemLedger(a)) continue;
    (out[a] = out[a] || []).push(m);
  }
  return out;
}

/** Quota mensal por fração em 2026 (cêntimos) · folha "Quotas 2026", linha 5. */
export const QUOTA_MENSAL_2026 = {
  cond_01: 3200, // R/C Esq · João Vaz
  cond_02: 3700, // R/C Dto · Filipe Solha
  cond_03: 4800, // 1.º Esq · Leonel Venâncio  (48 € — corrige os 47 € do seed antigo)
  cond_04: 3600, // 1.º Dto · Sílvia Gonçalves
  cond_05: 4900, // 2.º Esq · Ricardo Nabais Cordeiro
  cond_06: 3600, // 2.º Dto · António Figueiredo
  cond_07: 4700, // 3.º Esq · Nuno Pereira Silva
  cond_08: 3600, // 3.º Dto · Lurdes Serafim
  cond_09: 5100, // 4.º Esq · J. C. Monteiro
  cond_10: 3600, // 4.º Dto · Vitor Barata
};

/**
 * Último mês PAGO por fração (inclusive), em 2026.
 * Fonte: folha "Quotas 2026" (bloco Receitas 2026 + linha 23 "Última quota paga").
 *   cond_07 só pagou Jan-Mar (em atraso Abr/Mai) → 94 € em falta.
 *   cond_03 pagou até Junho · cond_09 pagou o ano todo (Jan-Dez).
 * Total recebido 2026 = 2.351,00 € (validado).
 */
const ULTIMO_MES_PAGO_2026 = {
  cond_01: 5,  cond_02: 5,  cond_03: 6,  cond_04: 5,  cond_05: 5,
  cond_06: 5,  cond_07: 3,  cond_08: 5,  cond_09: 12, cond_10: 5,
};

/** Constrói a matriz de pagamentos forçada (cêntimos) a partir das tabelas acima. */
export function construirMatrizForcada() {
  const pagamentos = {};
  for (const [tid, ultimoMes] of Object.entries(ULTIMO_MES_PAGO_2026)) {
    pagamentos[tid] = {};
    for (let m = 1; m <= ultimoMes; m++) {
      const mref = `${ANO}-${String(m).padStart(2, '0')}`;
      pagamentos[tid][mref] = QUOTA_MENSAL_2026[tid];
    }
  }
  return pagamentos;
}

/** Lê o ledger de um ano (default 2026, por compatibilidade). null se não existir. */
export async function getLedger(ano = ANO) {
  return store.getDoc('meta', ledgerIdDoAno(ano));
}

/**
 * Valor de quota pago por um condómino num mês (cêntimos).
 *  - Anos >= 2026: SEMPRE servido pelo ledger desse ano (0 se ainda não existir).
 *    Nunca lê recibos → impossível duplicar.
 *  - Anos anteriores: devolve null (o chamador usa o cálculo legado por recibos).
 */
export async function valorPagoNoMes(tenantId, mesRef) {
  if (!mesRef || mesRef.length < 7) return null;
  const ano = mesRef.slice(0, 4);
  if (!anoTemLedger(ano)) return null;
  const ledger = await getLedger(ano);
  return ledger?.pagamentos?.[tenantId]?.[mesRef] || 0;
}

/** Alias antigo (v1.0.34) · agora serve qualquer ano com ledger. */
export const valorPagoNoMes2026 = valorPagoNoMes;

/** Quota mensal de referência de um condómino (cêntimos). */
export function quotaMensal(tenantId) {
  return QUOTA_MENSAL_2026[tenantId] || 0;
}

/**
 * Regista no(s) ledger(s) o pagamento de quotas (chamado após emitir recibo real).
 * @param {string} tenantId
 * @param {Array<string>} meses - ['2026-12', '2027-01', ...]
 * @param {number} valorTotal_centimos - valor coberto pelas quotas (sem extras)
 *
 * v2.15 · meses de anos diferentes vão para o ledger do respetivo ano.
 * O valor é distribuído por igual por TODOS os meses do recibo com ledger
 * (mesma regra de sempre); suporta pagamentos parciais.
 */
export async function registarPagamento(tenantId, meses, valorTotal_centimos) {
  const porAno = agruparPorAno(meses);
  const nMeses = Object.values(porAno).reduce((s, l) => s + l.length, 0);
  if (nMeses === 0) return null;
  const porMes = Math.round((valorTotal_centimos || 0) / nMeses);

  let last = null;
  for (const [ano, lista] of Object.entries(porAno)) {
    let ledger = await getLedger(ano);
    if (!ledger) {
      // v1.0.35 · cria ledger VAZIO (NUNCA a matriz forçada).
      ledger = {
        id: ledgerIdDoAno(ano), ano,
        pagamentos: {},
        criadoEm: new Date().toISOString(),
        origem: 'criado por registo de pagamento',
      };
      if (ano === ANO) ledger.quotaMensal = { ...QUOTA_MENSAL_2026 };
    }
    if (!ledger.pagamentos) ledger.pagamentos = {};
    if (!ledger.pagamentos[tenantId]) ledger.pagamentos[tenantId] = {};
    for (const mref of lista.sort()) {
      const atual = ledger.pagamentos[tenantId][mref] || 0;
      ledger.pagamentos[tenantId][mref] = atual + porMes;
    }
    ledger.atualizadoEm = new Date().toISOString();
    last = await store.setDoc('meta', ledger);
  }
  return last;
}

/**
 * REVERTE (remove) do(s) ledger(s) o pagamento de quotas de um ou mais meses.
 * Usado ao cancelar um recibo de quota ou ao eliminar um pagamento na matriz.
 *
 * @param {string} tenantId
 * @param {Array<string>} meses - ['2026-12', '2027-01', ...]
 * @param {number} [valorTotal_centimos] - valor a remover, distribuído por igual
 *        por todos os meses com ledger. Se omitido, zera cada mês.
 *
 * Nunca deixa valores negativos. Se um mês ficar a 0, remove a chave do mês.
 */
export async function reverterPagamento(tenantId, meses, valorTotal_centimos = null) {
  const porAno = agruparPorAno(meses);
  const nMeses = Object.values(porAno).reduce((s, l) => s + l.length, 0);
  if (nMeses === 0) return null;
  const porMes = (valorTotal_centimos != null)
    ? Math.round(valorTotal_centimos / nMeses)
    : null;

  let last = null;
  for (const [ano, lista] of Object.entries(porAno)) {
    const ledger = await getLedger(ano);
    if (!ledger || !ledger.pagamentos || !ledger.pagamentos[tenantId]) continue;
    for (const mref of lista) {
      if (!(mref in ledger.pagamentos[tenantId])) continue;
      if (porMes == null) {
        delete ledger.pagamentos[tenantId][mref];
      } else {
        const novo = (ledger.pagamentos[tenantId][mref] || 0) - porMes;
        if (novo > 0) ledger.pagamentos[tenantId][mref] = novo;
        else delete ledger.pagamentos[tenantId][mref];
      }
    }
    if (Object.keys(ledger.pagamentos[tenantId]).length === 0) {
      delete ledger.pagamentos[tenantId];
    }
    ledger.atualizadoEm = new Date().toISOString();
    last = await store.setDoc('meta', ledger);
  }
  return last;
}

/**
 * FORÇA a matriz 2026 para coincidir exactamente com a folha "Quotas 2026".
 * Sobrescreve o ledger inteiro (operação idempotente).
 */
export async function forcarMatriz({ silent = false } = {}) {
  const doc = {
    id: LEDGER_ID,
    ano: ANO,
    quotaMensal: { ...QUOTA_MENSAL_2026 },
    pagamentos: construirMatrizForcada(),
    forcadoEm: new Date().toISOString(),
    origem: 'Contas_Condominio · folha "Quotas 2026" · forçado v1.0.34',
  };
  const saved = await store.setDoc('meta', doc);
  if (!silent) {
    const total = Object.values(doc.pagamentos)
      .reduce((s, m) => s + Object.values(m).reduce((a, b) => a + b, 0), 0);
    console.log(`[quotas-ledger] Matriz 2026 forçada · total recebido = ${(total / 100).toFixed(2)} €`);
  }
  return saved;
}

/** Total de quotas recebidas num ano segundo o ledger (cêntimos). */
export async function totalRecebidoAno(ano) {
  const ledger = await getLedger(ano);
  if (!ledger?.pagamentos) return 0;
  return Object.values(ledger.pagamentos)
    .reduce((s, m) => s + Object.values(m).reduce((a, b) => a + b, 0), 0);
}

/** Total de quotas recebidas em 2026 segundo o ledger (cêntimos). */
export async function totalRecebido2026() {
  const ledger = await getLedger(ANO);
  if (!ledger?.pagamentos) return 0;
  return Object.values(ledger.pagamentos)
    .reduce((s, m) => s + Object.values(m).reduce((a, b) => a + b, 0), 0);
}

/* ─────────────────────────────────────────────────────────────────────────
 * ESTADO DA QUOTA MENSAL (v1.0.40)
 * Dia-limite de pagamento = dia 8 do próprio mês.
 *   - 'pago'         : pago na totalidade
 *   - 'a_pagamento'  : dentro do prazo (dia 1 a 8 do mês), ainda não pago
 *   - 'atraso'       : após o dia 8 (ou mês passado), ainda não pago
 *   - 'futuro'       : mês ainda não começou
 * ──────────────────────────────────────────────────────────────────────── */
export const DIA_LIMITE_PAGAMENTO = 8;

export const ESTADO_QUOTA = {
  pago:        { label: 'Pago',        cor: '#047857', bg: 'rgba(16,185,129,.12)' },
  a_pagamento: { label: 'A pagamento', cor: '#1d4ed8', bg: 'rgba(59,130,246,.12)' },
  atraso:      { label: 'Em atraso',   cor: '#B91C1C', bg: 'rgba(239,68,68,.10)'  },
  futuro:      { label: 'A vencer',    cor: '#6b7280', bg: 'transparent'          },
};

/**
 * Calcula o estado de uma quota mensal tendo em conta a data-limite (dia 8).
 * @param {number} pago_centimos  valor já pago no mês
 * @param {number} quota_centimos quota esperada do mês
 * @param {number} ano  ano (ex.: 2026)
 * @param {number} mes  mês 1-12
 * @param {Date}   hoje data de referência (default: agora)
 */
export function estadoQuotaMes({ pago_centimos = 0, quota_centimos = 0, ano, mes, hoje = new Date() }) {
  if (quota_centimos > 0 && pago_centimos >= quota_centimos) return 'pago';
  const inicio = new Date(ano, mes - 1, 1, 0, 0, 0, 0);
  const limite = new Date(ano, mes - 1, DIA_LIMITE_PAGAMENTO, 23, 59, 59, 999);
  if (hoje > limite) return 'atraso';        // passou o dia 8 (ou mês anterior)
  if (hoje >= inicio) return 'a_pagamento';  // dia 1 a 8 do mês corrente
  return 'futuro';                            // mês ainda não começou
}

/** Mesmo cálculo a partir de uma referência 'YYYY-MM'. */
export function estadoQuotaMref({ pago_centimos, quota_centimos, mref, hoje = new Date() }) {
  const ano = Number(mref.slice(0, 4));
  const mes = Number(mref.slice(5, 7));
  return estadoQuotaMes({ pago_centimos, quota_centimos, ano, mes, hoje });
}