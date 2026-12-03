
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


// ───────────────────────── QUOTA DE CADA MÊS (v2.28) ─────────────────────────
/*
 * tenant.rentByYear[ano]            → quota mensal em vigor no ano (valor atual)
 * tenant.rentChangeByYear[ano]      → { desdeMes, anterior, alteradoEm, alteradoPor, origem }
 *     Quando a assembleia aprova uma quota nova SEM efeito retroativo, os meses
 *     1..desdeMes-1 mantêm o valor `anterior` (provisório). Sem esta entrada,
 *     o valor do ano aplica-se a todos os meses (= retroativo a janeiro).
 */

/** Quota devida por um condómino num mês 'AAAA-MM' (cêntimos). */
export function quotaDoMes(tenant, mref) {
  if (!tenant || !mref) return 0;
  const ano = String(mref).slice(0, 4);
  const mes = Number(String(mref).slice(5, 7));
  const atual = tenant.rentByYear?.[ano] || 0;
  const alt = tenant.rentChangeByYear?.[ano];
  if (alt && alt.desdeMes > 1 && mes < alt.desdeMes) return alt.anterior || 0;
  return atual;
}

/** Alteração de quota a meio do ano (ou null). */
export function alteracaoQuota(tenant, ano) {
  return tenant?.rentChangeByYear?.[String(ano)] || null;
}

/**
 * Distribui um valor pelos meses de um recibo: enche cada mês (por ordem) até à
 * quota desse mês, descontando o que já estava pago; o que sobrar vai para o
 * último mês. Sem quota conhecida, divide por igual (regra antiga).
 * @returns {Object<string, number>} { 'AAAA-MM': cêntimos }
 */
export function alocarPagamento(tenant, meses, valorTotal_centimos, jaPago = {}) {
  const lista = [...new Set(meses || [])].sort();
  const aloc = {};
  if (!lista.length) return aloc;
  const total = Math.max(0, Math.round(valorTotal_centimos || 0));
  const quotas = lista.map(m => quotaDoMes(tenant, m));
  if (!tenant || quotas.some(q => !q)) {
    const porMes = Math.floor(total / lista.length);
    let resto = total - porMes * lista.length;
    for (const m of lista) { aloc[m] = porMes + (resto > 0 ? 1 : 0); if (resto > 0) resto--; }
    return aloc;
  }
  let restante = total;
  lista.forEach((m, i) => {
    const falta = Math.max(0, quotas[i] - (jaPago[m] || 0));
    const v = Math.min(restante, falta);
    aloc[m] = v; restante -= v;
  });
  if (restante > 0) aloc[lista[lista.length - 1]] += restante;
  for (const m of Object.keys(aloc)) if (!aloc[m]) delete aloc[m];
  return aloc;
}

/**
 * Regista no(s) ledger(s) o pagamento de quotas (chamado após emitir recibo real).
 * @param {string} tenantId
 * @param {Array<string>} meses - ['2026-12', '2027-01', ...]
 * @param {number} valorTotal_centimos - valor coberto pelas quotas (sem extras)
 * @returns {Promise<Object<string,number>>} alocação por mês (guardada no recibo)
 *
 * v2.15 · meses de anos diferentes vão para o ledger do respetivo ano.
 * v2.28 · cada mês recebe até à SUA quota (suporta quotas diferentes ao longo do ano
 *         e acertos de diferenças); o excedente fica no último mês.
 */
export async function registarPagamento(tenantId, meses, valorTotal_centimos) {
  const lista = [...new Set(meses || [])].sort();
  if (!lista.length) return {};
  const tenant = await store.getDoc('tenants', tenantId).catch(() => null);
  const ledgers = {};
  const jaPago = {};
  for (const ano of Object.keys(agruparPorAno(lista))) {
    ledgers[ano] = await getLedger(ano);
    for (const m of agruparPorAno(lista)[ano]) jaPago[m] = ledgers[ano]?.pagamentos?.[tenantId]?.[m] || 0;
  }
  const aloc = alocarPagamento(tenant, lista, valorTotal_centimos, jaPago);

  for (const [ano, mesesAno] of Object.entries(agruparPorAno(Object.keys(aloc)))) {
    let ledger = ledgers[ano];
    if (!ledger) {
      // v1.0.35 · cria ledger VAZIO
      ledger = {
        id: ledgerIdDoAno(ano), ano,
        pagamentos: {},
        criadoEm: new Date().toISOString(),
        origem: 'criado por registo de pagamento',
      };
    }
    if (!ledger.pagamentos) ledger.pagamentos = {};
    if (!ledger.pagamentos[tenantId]) ledger.pagamentos[tenantId] = {};
    for (const mref of mesesAno) {
      ledger.pagamentos[tenantId][mref] = (ledger.pagamentos[tenantId][mref] || 0) + aloc[mref];
    }
    ledger.atualizadoEm = new Date().toISOString();
    await store.setDoc('meta', ledger);
  }
  return aloc;
}

/**
 * Reverte um pagamento no ledger.
 *  - `alocacao` ({mref: cêntimos}, guardada no recibo desde v2.28) → reverte exatamente.
 *  - Sem alocação (recibos antigos): divide `valorTotal_centimos` por igual.
 *  - valorTotal null e sem alocação → apaga os meses (usado na tabela de quotas).
 */
export async function reverterPagamento(tenantId, meses, valorTotal_centimos = null, alocacao = null) {
  const lista = alocacao ? Object.keys(alocacao) : (meses || []);
  const porAno = agruparPorAno(lista);
  const nMeses = Object.values(porAno).reduce((s, l) => s + l.length, 0);
  if (nMeses === 0) return null;
  const porMes = (!alocacao && valorTotal_centimos != null)
    ? Math.round(valorTotal_centimos / nMeses)
    : null;

  let last = null;
  for (const [ano, mesesAno] of Object.entries(porAno)) {
    const ledger = await getLedger(ano);
    if (!ledger || !ledger.pagamentos || !ledger.pagamentos[tenantId]) continue;
    for (const mref of mesesAno) {
      if (!(mref in ledger.pagamentos[tenantId])) continue;
      const tirar = alocacao ? alocacao[mref] : porMes;
      if (tirar == null) {
        delete ledger.pagamentos[tenantId][mref];
      } else {
        const novo = (ledger.pagamentos[tenantId][mref] || 0) - tirar;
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

/** Total de quotas recebidas num ano segundo o ledger (cêntimos). */
export async function totalRecebidoAno(ano) {
  const ledger = await getLedger(ano);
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