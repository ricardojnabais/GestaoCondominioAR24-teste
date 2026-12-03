/**
 * Migrações de dados pontuais · v2.21 (v2.22: mais robustas)
 *
 * Correm UMA vez, quando um administrador abre o Início. Cada uma fica registada em
 * meta.config.migracoes[<id>] (quando, quem, resultado) e nunca volta a correr.
 * Todas usam funções já existentes e testadas, e guardam histórico nos documentos.
 */
import * as store from '../store/local-store.js';
import * as rubricas from './rubricas.js';

/** 'Intervenções Condomínio' → 'intervencoescondominio' */
function norm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const MIGRACOES = [
  {
    id: 'v2.22-intervencoes-para-obras',
    descricao: 'Despesas de "Intervenções Condomínio" passam para "Obras / Intervenções" (rúbrica orçamentada)',
    async correr(operador) {
      const rubs = await store.listDocs('rubricas');
      const origens = rubs.filter(r => norm(r.nome) === 'intervencoescondominio');
      const idsOrigem = new Set(origens.map(r => r.id));

      // Destino: a rúbrica "Obras / Intervenções"; se houver várias, a que tem orçamento.
      const orcs = await store.listDocs('orcamentos');
      const comOrc = new Set(orcs.flatMap(o => Object.keys(o.despesas?.porRubrica || {})));
      const destinos = rubs.filter(r => norm(r.nome) === 'obrasintervencoes');
      const destino = destinos.find(r => comOrc.has(r.id)) || destinos[0];
      if (!destino) return { concluida: false, motivo: 'Não encontrei a rúbrica "Obras / Intervenções".' };

      // Despesas a mover: pela ligação à rúbrica OU pelo nome guardado na despesa (importadas)
      const todas = await store.listDocs('pagamentosDespesa');
      const aMover = todas.filter(d => d.rubricaId !== destino.id &&
        (idsOrigem.has(d.rubricaId) || norm(d.rubricaNome) === 'intervencoescondominio'));

      if (destino.terminadaEm) {
        destino.terminadaEm = null; destino.terminadaPor = null;
        await store.setDoc('rubricas', destino);
      }
      const r = aMover.length
        ? await rubricas.moverListaDespesas(aMover, destino.id, operador || 'migração', 'Intervenções Condomínio')
        : { n: 0, nTotal: 0, total_centimos: 0 };

      for (const o of origens) {
        if (o.id === destino.id || o.terminadaEm) continue;
        o.terminadaEm = Date.now(); o.terminadaPor = operador || null; o.fundidaEm = destino.id;
        await store.setDoc('rubricas', o);
      }

      // Confirmação: já não pode restar nenhuma despesa com esse nome/ligação
      const resto = (await store.listDocs('pagamentosDespesa')).filter(d => d.rubricaId !== destino.id &&
        (idsOrigem.has(d.rubricaId) || norm(d.rubricaNome) === 'intervencoescondominio'));
      return {
        concluida: resto.length === 0,
        motivo: resto.length ? `Ficaram ${resto.length} despesa(s) por mover.` : null,
        aplicada: r.nTotal > 0, n: r.n, nTotal: r.nTotal, total_centimos: r.total_centimos,
        origem: 'Intervenções Condomínio', destino: destino.nome,
        diagnostico: { rubricasOrigem: origens.length, destinos: destinos.length, encontradas: aMover.length },
      };
    },
  },
];

/**
 * Corre as migrações pendentes. Devolve as que aplicaram alterações (para avisar o utilizador).
 * Nunca lança erro para fora: uma falha fica registada e volta a tentar na próxima abertura.
 */
export async function correrPendentes(operador) {
  const aplicadas = [];
  for (const m of MIGRACOES) {
    try {
      const cfg = await store.getDoc('meta', 'config');
      if (!cfg || cfg.migracoes?.[m.id]?.estado === 'ok') continue;
      const res = await m.correr(operador);
      const c = await store.getDoc('meta', 'config');   // ler fresco antes de gravar
      c.migracoes = c.migracoes || {};
      const ant = c.migracoes[m.id] || {};
      c.migracoes[m.id] = {
        estado: res.concluida ? 'ok' : 'pendente',   // só fica 'ok' quando já não resta nada a corrigir
        em: new Date().toISOString(), por: operador || null,
        tentativas: (ant.tentativas || 0) + 1,
        descricao: m.descricao, resultado: JSON.parse(JSON.stringify(res, (k, v) => v === undefined ? null : v)),
      };
      await store.setDoc('meta', c);
      console.info(`[migracoes] ${m.id}:`, res);
      if (res.aplicada || !res.concluida) aplicadas.push({ ...res, descricao: m.descricao });
    } catch (e) {
      console.warn(`[migracoes] ${m.id} falhou:`, e);
    }
  }
  return aplicadas;
}
