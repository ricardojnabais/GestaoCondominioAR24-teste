/**
 * Exercício (ano contabilístico) · v2.15
 *
 * Fonte única para:
 *   - anos disponíveis nos seletores (dinâmico: deixa de haver 2024/2025/2026 escritos à mão)
 *   - estado do exercício (aberto | fechado) em meta.config.exercicios[ano]
 *   - bloqueio de escrita em anos fechados (recibos, despesas, outros recebimentos)
 *   - quotas provisórias do ano seguinte (até a assembleia aprovar o orçamento)
 *   - FECHO DE EXERCÍCIO: verificar → backup → transitar → arquivar → trancar
 *
 * Modelo de dados (sem coleções novas · tudo em `meta`):
 *   meta/config.exercicios      = { '2026': { estado:'fechado', fechadoEm, fechadoPor, saldoFinal_centimos, historico:[…] } }
 *   meta/config.saldoInicial    = { …, '2027': <saldo final 2026> }      (já existia)
 *   meta/config.quotasProvisorias = { '2027': { definidasEm, definidasPor, copiadasDe:'2026' } }
 *   meta/fecho2026              = retrato imutável do exercício fechado
 *   meta/quotas2027             = ledger de quotas do ano novo (criado vazio)
 */

import * as store from '../store/local-store.js';
import * as quotasLedger from './quotas-ledger.js';
import * as saldoBanco from './saldo-banco.js';
import * as emAberto from './em-aberto.js';
import * as despesas from './despesas.js';
import { APP_VERSION } from '../version.js';

/** Primeiro ano com dados na app (histórico importado). */
export const ANO_PRIMEIRO = 2024;

export function anoCorrente() { return new Date().getFullYear(); }

/**
 * Anos para os seletores, do mais antigo ao mais recente (strings).
 * @param {object} [o]
 * @param {boolean} [o.seguinte] inclui o ano seguinte (ex.: recibos/contas do condómino)
 * @param {number}  [o.desde]    primeiro ano (default ANO_PRIMEIRO)
 */
export function anosDisponiveis({ seguinte = false, desde = ANO_PRIMEIRO } = {}) {
  const fim = anoCorrente() + (seguinte ? 1 : 0);
  const out = [];
  for (let a = desde; a <= fim; a++) out.push(String(a));
  return out;
}

/**
 * HTML das <option> de um seletor de ano. Anos fechados aparecem como "2026 · arquivo".
 * Se o ano selecionado não estiver na lista (ex.: estado antigo), é acrescentado
 * para o seletor nunca mostrar um ano diferente do que está a ser visto.
 */
export async function opcoesAnoHTML(selecionado, { todos = false, seguinte = false, desde } = {}) {
  const anos = anosDisponiveis({ seguinte, desde });
  const sel = String(selecionado);
  if (sel !== 'todos' && !anos.includes(sel)) anos.push(sel);
  const fechados = await anosFechados();
  // v2.28.7 · se o ano corrente já foi fechado (ex.: fecho feito a 31/12), o ano seguinte
  // fica disponível nos seletores.
  const seg = String(anoCorrente() + 1);
  if (fechados.has(String(anoCorrente())) && !anos.includes(seg)) anos.push(seg);
  anos.sort();
  const opts = anos.map(a =>
    `<option value="${a}" ${sel === a ? 'selected' : ''}>${a}${fechados.has(a) ? ' · arquivo' : ''}</option>`
  ).join('');
  return (todos ? `<option value="todos" ${sel === 'todos' ? 'selected' : ''}>Todos</option>` : '') + opts;
}

// ───────────────────────── ESTADO ─────────────────────────

async function config() {
  return (await store.getDoc('meta', 'config')) || null;
}

export async function anosFechados() {
  const c = await config();
  const set = new Set();
  for (const [ano, e] of Object.entries(c?.exercicios || {})) {
    if (e?.estado === 'fechado') set.add(ano);
  }
  return set;
}

export async function isFechado(ano) {
  const c = await config();
  return c?.exercicios?.[String(ano)]?.estado === 'fechado';
}

/**
 * Lança erro se a data (ISO 'YYYY-MM-DD') ou ano pertencer a um exercício fechado.
 * @param {string|number} dataOuAno
 * @param {string} oQue texto para a mensagem (ex.: 'emitir recibos')
 */
export async function assertAberto(dataOuAno, oQue = 'alterar movimentos') {
  const ano = String(dataOuAno).slice(0, 4);
  if (await isFechado(ano)) {
    throw new Error(
      `O exercício ${ano} está fechado: não é possível ${oQue} com data de ${ano}.\n` +
      `Se for mesmo necessário, reabre o exercício em Fecho de Exercício (fica registado o motivo).`
    );
  }
}

// ───────────────────────── QUOTAS PROVISÓRIAS ─────────────────────────

/**
 * Copia a quota mensal de `anoBase` para `anoNovo` em cada condómino ativo que ainda
 * não tenha quota em `anoNovo`, e marca o ano como "quotas provisórias".
 * Usado quando o orçamento do ano novo só é aprovado na assembleia (já com o ano a decorrer).
 * @returns {Promise<{copiadas:number}>}
 */
export async function definirQuotasProvisorias(anoNovo, anoBase, operador) {
  const novo = String(anoNovo), base = String(anoBase);
  const tenants = await store.listDocs('tenants');
  let copiadas = 0;
  for (const t of tenants) {
    if (t.inativoEm) continue;
    if (t.rentByYear?.[novo]) continue;
    const q = t.rentByYear?.[base];
    if (!q) continue;
    t.rentByYear = { ...(t.rentByYear || {}), [novo]: q };
    await store.setDoc('tenants', t);
    copiadas++;
  }
  const c = await config();
  c.quotasProvisorias = c.quotasProvisorias || {};
  c.quotasProvisorias[novo] = {
    definidasEm: new Date().toISOString(),
    definidasPor: operador || null,
    copiadasDe: base,
  };
  await store.setDoc('meta', limpo(c));
  return { copiadas };
}

/**
 * v03.01 · Regra permanente (decisão do Ricardo, 26/12/2026): a 1 de janeiro, enquanto a assembleia
 * não aprovar o orçamento do ano, a quota de cada fração é a do ano anterior, marcada como
 * provisória ("pendente de aprovação na assembleia"). Não mexe em frações que já têm quota no ano.
 * Chamado ao abrir o Início do admin e ao fechar o exercício anterior. Idempotente.
 * @returns {Promise<{copiadas:number}>}
 */
export async function garantirQuotasProvisorias(ano = new Date().getFullYear(), operador = null) {
  const a = String(ano), base = String(Number(ano) - 1);
  const orcs = await store.listDocs('orcamentos');
  if (orcs.some(o => String(o.ano) === a && o.estado === 'aprovado')) return { copiadas: 0 };
  const tenants = (await store.listDocs('tenants')).filter(t => !t.inativoEm);
  if (!tenants.some(t => !t.rentByYear?.[a] && t.rentByYear?.[base])) return { copiadas: 0 };
  return definirQuotasProvisorias(a, base, operador || 'automático (regra de 1 de janeiro)');
}

export async function quotasSaoProvisorias(ano) {
  const c = await config();
  return !!c?.quotasProvisorias?.[String(ano)];
}

/** Chamado quando o orçamento do ano é aprovado: as quotas deixam de ser provisórias. */
export async function marcarQuotasAprovadas(ano, operador) {
  const c = await config();
  if (!c?.quotasProvisorias?.[String(ano)]) return;
  c.quotasProvisoriasHistorico = c.quotasProvisoriasHistorico || {};
  c.quotasProvisoriasHistorico[String(ano)] = {
    ...c.quotasProvisorias[String(ano)],
    substituidasEm: new Date().toISOString(),
    substituidasPor: operador || null,
  };
  delete c.quotasProvisorias[String(ano)];
  await store.setDoc('meta', limpo(c));
}

// ───────────────────────── FECHO DE EXERCÍCIO ─────────────────────────

/**
 * O Firestore recusa campos `undefined` (ex.: despesas importadas sem rubricaNome).
 * Remove-os (e troca undefined em listas por null) antes de gravar.
 */
function limpo(o) {
  return JSON.parse(JSON.stringify(o, (k, v) => (v === undefined ? null : v)));
}

function eur(c) {
  return ((c || 0) / 100).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

/**
 * Passo 1 · Verificar (SÓ LEITURA). Calcula tudo o que o fecho vai gravar.
 * @returns {Promise<object>} { ano, anoSeguinte, checks[], podeFechar, saldo, dividas[], numeracao, quotas, ... }
 */
export async function prepararFecho(ano) {
  const a = String(ano);
  const seg = String(Number(ano) + 1);
  const hoje = new Date();
  const c = (await config()) || {};
  const tenants = (await store.listDocs('tenants')).filter(t => !t.inativoEm);
  const jaFechado = c.exercicios?.[a]?.estado === 'fechado';

  // Saldo
  const saldo = await saldoBanco.calcularSaldo(a);
  const sc = c.saldoConhecido || null;
  // O saldo real tem de ser de dezembro do ano a fechar (idealmente 31/12, pelo extrato).
  const scDezembro = !!(sc?.data && sc.data.startsWith(`${a}-12`));
  const diferenca = scDezembro ? (sc.total_centimos - saldo.saldo) : null;

  // Quotas do ano seguinte
  const semQuota = tenants.filter(t => !t.rentByYear?.[seg]);
  const provisorias = !!c.quotasProvisorias?.[seg];
  const orcs = await store.listDocs('orcamentos');
  const orcAprovado = orcs.some(o => String(o.ano) === seg && o.estado === 'aprovado');

  // Dívidas de quotas do ano a fechar (calculadas como se já estivéssemos no ano seguinte)
  const dividas = (await emAberto.dividasArrastadas(Number(seg)))
    .filter(d => d.calculada && d.ano === a);
  const totalDividas = dividas.reduce((s, d) => s + (d.valor_centimos || 0), 0);

  // Prestações por liquidar (só informação · os planos atravessam anos)
  const prestacoes = await store.listDocs('prestacoes');
  const prestPendentes = prestacoes.filter(p => p.estado !== 'paga' && (p.valor_centimos || 0) > 0).length;

  // Numeração
  const ultimoRecibo = Math.max(0, (c.nextNumberByYear?.[a] || 1) - 1);
  const ultimaDecl = Math.max(0, (c.nextDeclByYear?.[a] || 1) - 1);
  const proxRecibo = c.nextNumberByYear?.[seg] || 1;
  const fmt = (n, y) => `${String(n).padStart(3, '0')}/ADM${y}`;

  const anoTerminou = hoje >= new Date(Number(seg), 0, 1);

  const checks = [
    { id: 'data', ok: anoTerminou, bloqueia: true,
      texto: anoTerminou ? `O ano ${a} terminou.` : `O fecho só pode ser gravado a partir de 1/1/${seg} (podes ver a pré-visualização).` },
    { id: 'aberto', ok: !jaFechado, bloqueia: true,
      texto: jaFechado ? `O exercício ${a} já está fechado.` : `O exercício ${a} está aberto.` },
    // v03.01 · sem quota no ano seguinte, o fecho copia as de `a` como provisórias (regra permanente)
    { id: 'quotas', ok: semQuota.length === 0 || (!orcAprovado && semQuota.every(t => t.rentByYear?.[a])), bloqueia: true,
      texto: semQuota.length === 0
        ? `Quota ${seg} definida para as ${tenants.length} frações` +
          (orcAprovado ? ' (orçamento aprovado).' : provisorias ? ` (iguais às de ${a}, pendentes de aprovação na assembleia).` : '.')
        : !orcAprovado && semQuota.every(t => t.rentByYear?.[a])
          ? `Quotas ${seg}: ao fechar ficam iguais às de ${a}, pendentes de aprovação na assembleia (regra automática).`
          : `Falta quota ${seg} em ${semQuota.length} fração(ões) sem quota em ${a}: ${semQuota.filter(t => !t.rentByYear?.[a]).map(t => t.fraction).join(', ')}. Define-a em Condóminos.`,
      acao: null },
    { id: 'saldoBPI', ok: scDezembro, bloqueia: true,
      texto: scDezembro
        ? `Saldo real BPI registado (${sc.data}): ${eur(sc.total_centimos)}.`
        : `Regista o saldo real do BPI a 31/12/${a} em Situação Bancária (com o extrato de dezembro).` },
    { id: 'diferenca', ok: diferenca === 0 || diferenca === null, bloqueia: false,
      texto: diferenca === null
        ? `Sem comparação saldo calculado vs BPI.`
        : diferenca === 0 ? `Saldo calculado coincide com o BPI.`
        : `Diferença saldo calculado vs BPI: ${eur(diferenca)}. Não bloqueia, mas fica registada no fecho.` },
    { id: 'dividas', ok: true, bloqueia: false,
      texto: dividas.length
        ? `${dividas.length} fração(ões) ficam com quotas de ${a} em falta (${eur(totalDividas)}). Continuam a aparecer em Em Aberto, Avisos e Declarações.`
        : `Nenhuma quota de ${a} em falta.` },
    { id: 'prestacoes', ok: true, bloqueia: false,
      texto: `${prestPendentes} prestação(ões) de planos por liquidar · não mudam com o fecho.` },
  ];

  return {
    ano: a, anoSeguinte: seg, jaFechado, anoTerminou,
    checks,
    podeFechar: checks.every(k => k.ok || !k.bloqueia),
    saldo, saldoConhecido: sc, diferenca,
    dividas, totalDividas,
    quotas: { semQuota: semQuota.map(t => t.fraction), provisorias, orcAprovado },
    numeracao: {
      ultimoRecibo: ultimoRecibo ? fmt(ultimoRecibo, a) : '—',
      ultimaDeclaracao: ultimaDecl ? `${String(ultimaDecl).padStart(3, '0')}/${a}` : '—',
      proximoRecibo: fmt(proxRecibo, seg),
    },
    prestPendentes,
  };
}

/**
 * Passos 3–5 · Transitar, arquivar e trancar. Exige que prepararFecho() não tenha bloqueios.
 * O backup (passo 2) é feito pela página ANTES de chamar isto.
 */
export async function executarFecho(ano, operador) {
  const p = await prepararFecho(ano);
  if (!p.podeFechar) {
    const falhas = p.checks.filter(k => k.bloqueia && !k.ok).map(k => '• ' + k.texto).join('\n');
    throw new Error('Não é possível fechar:\n' + falhas);
  }
  const a = p.ano, seg = p.anoSeguinte;
  const agora = new Date().toISOString();
  if (p.quotas.semQuota.length && !p.quotas.orcAprovado) await definirQuotasProvisorias(seg, a, operador);

  // 4. Arquivar · retrato imutável (escrito primeiro: se algo falhar depois, o retrato existe)
  const tenants = await store.listDocs('tenants');
  const ledger = await quotasLedger.getLedger(a);
  const porRubrica = await despesas.totalPorRubrica(a);
  const retrato = {
    id: `fecho${a}`,
    ano: a,
    fechadoEm: agora,
    fechadoPor: operador || null,
    versaoApp: APP_VERSION,
    saldo: {
      inicial_centimos: p.saldo.saldoInicial,
      receitas_centimos: p.saldo.receitas,
      despesas_centimos: p.saldo.despesas,
      final_centimos: p.saldo.saldo,
      bpi_centimos: p.saldoConhecido?.total_centimos ?? null,
      bpiData: p.saldoConhecido?.data ?? null,
      diferenca_centimos: p.diferenca,
    },
    despesasPorRubrica: porRubrica,
    quotas: {
      mensalPorTenant: Object.fromEntries(tenants.map(t => [t.id, t.rentByYear?.[a] || 0])),
      alteracoes: Object.fromEntries(tenants.filter(t => t.rentChangeByYear?.[a]).map(t => [t.id, t.rentChangeByYear[a]])),  // v2.28
      pagamentos: ledger?.pagamentos || {},
      totalRecebido_centimos: await quotasLedger.totalRecebidoAno(a),
    },
    dividas: p.dividas.map(d => ({
      tenantId: d.tenantId, fraction: d.fraction, tenantName: d.tenantName,
      valor_centimos: d.valor_centimos, meses: d.mesesFaltaRef || [],
    })),
    numeracao: p.numeracao,
    quotasAnoSeguinteProvisorias: p.quotas.provisorias,
  };
  await store.setDoc('meta', limpo(retrato));

  // 3. Transitar · ledger do ano novo (vazio, se ainda não existir)
  const ledgerSeg = await quotasLedger.getLedger(seg);
  if (!ledgerSeg) {
    await store.setDoc('meta', limpo({
      id: quotasLedger.ledgerIdDoAno(seg), ano: seg, pagamentos: {},
      criadoEm: agora, origem: `criado no fecho do exercício ${a}`,
    }));
  }

  // 3+5. Saldo inicial do ano novo + trancar (uma só escrita do config, lido fresco)
  const c = await store.getDoc('meta', 'config');
  c.saldoInicial = { ...(c.saldoInicial || {}), [seg]: p.saldo.saldo };
  c.exercicios = c.exercicios || {};
  const anterior = c.exercicios[a] || {};
  c.exercicios[a] = {
    ...anterior,
    estado: 'fechado',
    fechadoEm: agora,
    fechadoPor: operador || null,
    saldoFinal_centimos: p.saldo.saldo,
    historico: [...(anterior.historico || []), { acao: 'fechado', em: agora, por: operador || null }],
  };
  await store.setDoc('meta', limpo(c));

  // Confirmar que ficou mesmo gravado
  if (!(await isFechado(a))) {
    throw new Error('O fecho foi enviado mas o estado não ficou "fechado". Tira uma captura de ecrã e avisa.');
  }
  return { retrato, saldoInicialSeguinte: p.saldo.saldo };
}

/**
 * Reabre um exercício fechado (exige motivo). O saldo inicial do ano seguinte
 * NÃO é apagado; volta a ser recalculado quando o ano for fechado de novo.
 */
export async function reabrir(ano, motivo, operador) {
  if (!motivo || !motivo.trim()) throw new Error('Indica o motivo da reabertura.');
  const a = String(ano);
  const c = await store.getDoc('meta', 'config');
  const e = c?.exercicios?.[a];
  if (e?.estado !== 'fechado') throw new Error(`O exercício ${a} não está fechado.`);
  const agora = new Date().toISOString();
  c.exercicios[a] = {
    ...e,
    estado: 'aberto',
    historico: [...(e.historico || []), { acao: 'reaberto', em: agora, por: operador || null, motivo: motivo.trim() }],
  };
  await store.setDoc('meta', limpo(c));
}

/** Estado + histórico de um ano (para a página). */
export async function infoExercicio(ano) {
  const c = await config();
  const e = c?.exercicios?.[String(ano)] || { estado: 'aberto', historico: [] };
  const retrato = await store.getDoc('meta', `fecho${ano}`);
  return { ...e, estado: e.estado || 'aberto', retrato };
}
