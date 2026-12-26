/**
 * Resumo público das contas · v2.26
 *
 * PORQUÊ: por privacidade, as regras do Firestore só deixam cada condómino ler os SEUS
 * recibos e o SEU tenant. Se o portal calcular saldo/receitas/atrasos com o que consegue
 * ler, os números saem errados (ex.: saldo 1459,86 € em vez de 3285,86 €; "1 condómino").
 *
 * COMO: o ADMIN calcula os números com acesso total e grava um resumo AGREGADO (sem nomes
 * de condóminos) em meta/resumoPublico{ANO}. O portal do condómino só lê esse resumo.
 * É republicado sempre que o admin abre o Início ou a Análise, e após registar movimentos.
 */
import * as despesasMod from './despesas.js';
import * as store from '../store/local-store.js';
import * as analise from './analise.js';
import * as orcamento from './orcamento.js';
import * as emAberto from './em-aberto.js';
import * as quotasLedger from './quotas-ledger.js';

const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];

export function docId(ano) { return `resumoPublico${ano}`; }

/** Calcula e grava o resumo de um ano (só o admin deve chamar). */
export async function publicar(ano = String(new Date().getFullYear())) {
  const a = String(ano);
  const [kpis, despRubricas, orcSumario, orcExecucao, atrasos, tenants, mensal, evolSaldo, creditos] = await Promise.all([
    analise.kpisYTD(a),
    analise.despesasPorRubrica(a),
    orcamento.execucaoSumario(a).catch(() => null),
    orcamento.execucaoPorRubrica(a).catch(() => []),
    emAberto.quotasAtrasoTotal(Number(a)).catch(() => []),
    store.listDocs('tenants'),
    analise.movimentosMensais(a).catch(() => []),     // v2.28.14 · gráficos do portal
    analise.evolucaoSaldo(a).catch(() => []),
    despesasMod.creditosResumo(a).catch(() => null),   // v2.28.19 · notas de crédito
  ]);
  const ativos = tenants.filter(t => !t.inativoEm);
  const receitasAno = await orcamento.receitasRealizadas(a).catch(() => null);

  // Quotas do mês corrente pagas (ou de dezembro, para anos passados)
  const hoje = new Date();
  const mesNum = String(hoje.getFullYear()) === a ? hoje.getMonth() + 1 : 12;
  const mref = `${a}-${String(mesNum).padStart(2, '0')}`;
  let pagasMes = 0, comQuota = 0;
  for (const t of ativos) {
    const q = quotasLedger.quotaDoMes(t, mref);
    if (!q) continue;
    comQuota++;
    const pago = (await quotasLedger.valorPagoNoMes(t.id, mref)) ?? 0;
    if (pago >= q - 100) pagasMes++;
  }

  const emAtraso = atrasos.length;
  const resumo = {
    id: docId(a),
    ano: a,
    atualizadoEm: new Date().toISOString(),
    saldoBancario_centimos: kpis.saldoBancarioAtual_centimos,
    // v2.27.2 · mesma regra da Análise → Execução do orçamento (2026: quotas do ano + CMA;
    // a partir de 2027: todos os recebimentos)
    receitasYTD_centimos: receitasAno ?? ((kpis.recebidoYTD_centimos || 0) + (kpis.outrosRecYTD_centimos || 0)),
    despesasYTD_centimos: kpis.despesasYTD_centimos,
    taxaCobranca: kpis.taxaCobrancaYTD,
    // v2.28.14 · só números agregados, sem nomes (painel igual ao da Análise)
    recebidoVencido_centimos: kpis.recebidoVencido_centimos ?? null,
    esperadoVencido_centimos: kpis.esperadoYTD_centimos ?? null,
    mensal: (mensal || []).map(m => ({ mes: m.mes, receitas_centimos: m.receitas_centimos || 0, despesas_centimos: m.despesas_centimos || 0 })),
    saldoMensal: (evolSaldo || []).map(p => ({ mes: p.mes, saldo_centimos: p.saldoFimMes_centimos })),
    creditos: creditos ? {
      totais: creditos.totais,
      porRubrica: creditos.porRubrica.map(l => ({ nome: l.nome, disponivel: l.disponivel, emitidoAno: l.emitidoAno, usadoAno: l.usadoAno })),
    } : null,
    condominos: { total: ativos.length, emAtraso, emDia: ativos.length - emAtraso },
    totalEmAtraso_centimos: atrasos.reduce((s, x) => s + (x.totalEmFalta || 0), 0),
    quotasMes: { mes: mref, mesNome: MESES[mesNum - 1], pagas: pagasMes, total: comQuota },
    despesasPorRubrica: despRubricas.map(r => ({ rubricaId: r.rubricaId, nome: r.nome, total_centimos: r.total_centimos ?? r.total ?? 0, pct: r.pct ?? r.percentagem ?? null })),
    orcamento: orcSumario || null,
    execucao: (orcExecucao || []).map(l => ({
      nome: l.nome, orcado_centimos: l.orcado_centimos, realizado_centimos: l.realizado_centimos,
      diferenca_centimos: l.diferenca_centimos, percentagem: l.percentagem, status: l.status,
    })),
  };
  const limpo = JSON.parse(JSON.stringify(resumo, (k, v) => v === undefined ? null : v));

  // v2.27 · gravado em DOIS sítios. (1) documento próprio; (2) dentro de meta/config, que o
  // portal de certeza consegue ler (é de lá que vêm o IBAN e as definições). Se um falhar
  // por causa das regras do Firestore, o outro garante que o portal tem os números.
  const erros = [];
  let gravado = 0;
  try { await store.setDoc('meta', limpo); gravado++; } catch (e) { erros.push('doc: ' + (e.code || e.message)); }
  try {
    const { id: _i, ...semId } = limpo;
    await store.atualizarCampo('meta', 'config', ['resumoPublico', a], semId); gravado++;
  } catch (e) { erros.push('config: ' + (e.code || e.message)); }
  estadoUltimaPublicacao = { em: new Date().toISOString(), ano: a, ok: gravado > 0, erros };
  if (!gravado) throw new Error('Não foi possível gravar o resumo do portal (' + erros.join(' · ') + ')');
  // v03.01 · valores em aberto de cada condómino, na sua cópia privada (o portal mostra o mesmo que o admin)
  try { await (await import('./contas-abertas.js')).publicarEmAbertoPortal(Number(a)); }
  catch (e) { console.warn('[resumo] valores em aberto por condómino:', e?.message || e); }
  return resumo;
}

/** Estado da última publicação (para o Cockpit mostrar). */
export let estadoUltimaPublicacao = null;

/** Publica o ano corrente (e o anterior até março, para consulta do exercício fechado). */
export async function publicarAtual() {
  const ano = new Date().getFullYear();
  await publicar(String(ano));
  if (new Date().getMonth() < 3) await publicar(String(ano - 1)).catch(() => {});
}

/** Lê o resumo (portal do condómino). */
export async function ler(ano) {
  // v2.27 · direto do servidor (não depende das subscrições do portal); depois meta/config.
  const a = String(ano);
  const falhas = [];
  try { const d = await store.lerDocDireto('meta', docId(a)); if (d) return d; }
  catch (e) { falhas.push(e.code || e.message); }
  try {
    const cfg = await store.lerDocDireto('meta', 'config');
    if (cfg?.resumoPublico?.[a]) return { id: docId(a), ...cfg.resumoPublico[a] };
  } catch (e) { falhas.push(e.code || e.message); }
  const c2 = await store.getDoc('meta', 'config');
  if (c2?.resumoPublico?.[a]) return { id: docId(a), ...c2.resumoPublico[a] };
  const c1 = await store.getDoc('meta', docId(a));
  if (c1) return c1;
  if (falhas.length) { const e = new Error(falhas.join(' · ')); e.falhas = falhas; throw e; }
  return null;
}
