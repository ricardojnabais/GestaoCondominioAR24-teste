/**
 * Rúbricas · categorias de despesa do condomínio.
 *
 * Modelo:
 *   id, nome, categoria, fixa,
 *   criadaEm (timestamp), criadaPor (operador),
 *   terminadaEm (timestamp | null), terminadaPor (operador | null)
 *
 * Regra: nunca se APAGA uma rúbrica. Quando deixa de ser usada,
 * "termina-se" (terminadaEm = Date.now()). Despesas históricas mantêm-se
 * associadas. Listagens em modais novos mostram apenas rúbricas ATIVAS.
 * Filtros em relatórios mostram TODAS (com indicador visual).
 */

import * as store from '../store/local-store.js';
import * as exercicio from './exercicio.js';

/**
 * Lista todas as rúbricas.
 * @param {Object} [filters] - { ativasApenas: bool }
 */
export async function listar(filters = {}) {
  let all = await store.listDocs('rubricas');
  if (filters.ativasApenas) {
    all = all.filter(r => !r.terminadaEm);
  }
  all.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  return all;
}

/**
 * Cria uma nova rúbrica.
 * @param {Object} data - { nome, categoria?, fixa? }
 * @param {string} operatorName - quem está a criar
 */
export async function criar(data, operatorName) {
  if (!data.nome || !data.nome.trim()) {
    throw new Error('Indica um nome para a rúbrica.');
  }
  const nome = data.nome.trim();

  // Verificar duplicados (case-insensitive)
  const existing = await store.listDocs('rubricas');
  if (existing.some(r => r.nome.toLowerCase() === nome.toLowerCase())) {
    throw new Error(`Já existe uma rúbrica "${nome}".`);
  }

  const doc = {
    nome,
    categoria: data.categoria || 'diversos',
    fixa: !!data.fixa,
    criadaEm: Date.now(),
    criadaPor: operatorName || null,
    terminadaEm: null,
    terminadaPor: null
  };
  return await store.setDoc('rubricas', doc);
}

/**
 * Termina uma rúbrica (não apaga). Despesas históricas continuam associadas.
 * Não permitir terminar se tiver despesas no ano corrente.
 */
export async function terminar(rubricaId, operatorName) {
  const r = await store.getDoc('rubricas', rubricaId);
  if (!r) throw new Error('Rúbrica não encontrada.');
  if (r.terminadaEm) throw new Error('Rúbrica já estava terminada.');

  // Validar que não há despesas em curso (mês corrente do ano)
  const anoActual = new Date().getFullYear().toString();
  const despesasAno = await store.queryDocs('pagamentosDespesa', { ano: anoActual });
  const usoRecente = despesasAno.filter(d =>
    d.rubricaId === rubricaId &&
    !d.cancelada &&
    (Date.now() - new Date(d.data).getTime() < 60 * 24 * 60 * 60 * 1000)  // últimos 60 dias
  );
  if (usoRecente.length > 0) {
    throw new Error(
      `Esta rúbrica tem ${usoRecente.length} despesa(s) registada(s) nos últimos 60 dias. ` +
      `Confirma que deixa mesmo de ser usada antes de terminar.`
    );
  }

  r.terminadaEm = Date.now();
  r.terminadaPor = operatorName || null;
  return await store.setDoc('rubricas', r);
}

/**
 * Reativa uma rúbrica terminada.
 */
export async function reactivar(rubricaId) {
  const r = await store.getDoc('rubricas', rubricaId);
  if (!r) throw new Error('Rúbrica não encontrada.');
  r.terminadaEm = null;
  r.terminadaPor = null;
  return await store.setDoc('rubricas', r);
}

/**
 * Devolve as rúbricas ativas (atalho).
 */
export async function ativas() {
  return listar({ ativasApenas: true });
}

/**
 * v2.20 · Conta as despesas de uma rúbrica (todas as datas), para pré-visualizar a mudança.
 * @returns {Promise<{n:number, total_centimos:number, anos:string[]}>}
 */
export async function resumoDespesas(rubricaId) {
  const todas = await store.listDocs('pagamentosDespesa');
  const lista = todas.filter(d => d.rubricaId === rubricaId);
  const validas = lista.filter(d => !d.cancelada && !d.cancelado && !d.estornoDe);
  return {
    n: validas.length,
    nTotal: lista.length,
    total_centimos: validas.reduce((s, d) => s + (d.valor_centimos || 0), 0),
    anos: [...new Set(lista.map(d => String(d.ano || (d.data || '').slice(0, 4))))].sort(),
  };
}

/**
 * v2.20 · Move TODAS as despesas de uma rúbrica para outra (inclui anuladas e estornos,
 * para os pares ficarem juntos). Corrige despesas lançadas na rúbrica errada, por exemplo
 * "Intervenções Condomínio" → "Obras / Intervenções" (a que tem orçamento).
 *
 * - Recusa se alguma despesa for de um exercício fechado.
 * - Guarda o histórico da mudança em cada despesa (historicoRubrica).
 * - Opcionalmente desativa a rúbrica de origem (fica vazia).
 */
export async function moverDespesas(origemId, destinoId, operatorName, { desativarOrigem = false } = {}) {
  if (!origemId || !destinoId) throw new Error('Escolhe a rúbrica de destino.');
  if (origemId === destinoId) throw new Error('A rúbrica de destino tem de ser diferente.');
  const origem = await store.getDoc('rubricas', origemId);
  if (!origem) throw new Error('Rúbrica não encontrada.');
  const todas = await store.listDocs('pagamentosDespesa');
  const lista = todas.filter(d => d.rubricaId === origemId);
  const r = await moverListaDespesas(lista, destinoId, operatorName, origem.nome);
  if (desativarOrigem && !origem.terminadaEm) {
    origem.terminadaEm = Date.now();
    origem.terminadaPor = operatorName || null;
    origem.fundidaEm = destinoId;
    await store.setDoc('rubricas', origem);
  }
  return r;
}

/**
 * v2.21 · Move uma LISTA de despesas para a rúbrica de destino (base de moverDespesas e das
 * migrações, que também apanham despesas importadas só com o nome da rúbrica).
 */
export async function moverListaDespesas(lista, destinoId, operatorName, origemNome = null) {
  const destino = await store.getDoc('rubricas', destinoId);
  if (!destino) throw new Error('Rúbrica de destino não encontrada.');
  if (destino.terminadaEm) throw new Error(`A rúbrica "${destino.nome}" está inativa. Ativa-a primeiro.`);
  const anos = [...new Set(lista.map(d => String(d.ano || (d.data || '').slice(0, 4))))];
  for (const a of anos) {
    if (await exercicio.isFechado(a)) {
      throw new Error(`Há despesas desta rúbrica no exercício ${a}, que está fechado. Reabre-o primeiro.`);
    }
  }
  const agora = new Date().toISOString();
  let total = 0, n = 0;
  for (const d of lista) {
    d.historicoRubrica = [...(d.historicoRubrica || []), {
      de: d.rubricaId || null, deNome: d.rubricaNome || origemNome || null,
      para: destinoId, paraNome: destino.nome, em: agora, por: operatorName || null,
    }];
    d.rubricaId = destinoId;
    d.rubricaNome = destino.nome;
    await store.setDoc('pagamentosDespesa', d);
    if (!d.cancelada && !d.cancelado && !d.estornoDe) { n++; total += d.valor_centimos || 0; }
  }
  return { n, nTotal: lista.length, total_centimos: total };
}
