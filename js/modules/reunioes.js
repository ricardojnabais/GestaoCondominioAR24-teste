/**
 * Reuniões de condomínio (assembleias) · v2.28.26
 *
 * Cada reunião é um documento na coleção `meta` (id "reuniao_<timestamp>", tipoDoc
 * "reuniao"): assim não é preciso alterar as regras do Firestore para uma coleção nova.
 *
 * Regras de votação (decididas com a administração):
 *  - 1 voto por fração presente ou representada (não é por permilagem);
 *  - ponto simples: A favor / Contra / Abstenção; aprovado se houver mais votos a favor
 *    do que contra; empate é sinalizado e não é decidido pela app;
 *  - orçamento: votação por secção (despesas, quotas, outras receitas);
 *  - administração: lista única → aprovar/rejeitar; 2+ listas → cada fração escolhe uma
 *    lista ou abstém-se; ganha a mais votada (empate sinalizado).
 *  O resultado calculado é sempre uma sugestão: a administração confirma.
 *
 * O que os condóminos podem ver é copiado para meta/config.assembleiaPublica (o portal
 * já lê esse documento), e só o que a administração escolheu publicar.
 */

import * as store from '../store/local-store.js';
import { compararFracao, letraFracao, formatMoney } from '../utils/format.js';

export const TIPO_DOC = 'reuniao';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const uid = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ───────────────────────── CRUD ─────────────────────────

export async function listar() {
  const docs = (await store.listDocs('meta')).filter(d => d.tipoDoc === TIPO_DOC);
  return docs.sort((a, b) => String(b.data).localeCompare(String(a.data)));
}

export async function obter(id) {
  const d = await store.getDoc('meta', id);
  return d && d.tipoDoc === TIPO_DOC ? d : null;
}

/** Cria uma reunião ordinária com os pontos fixos. */
export async function criar({ data, hora = '21:00', hora2 = '21:30', local = 'Sala do condomínio', tipo = 'ordinaria' }, operatorName) {
  if (!data) throw new Error('Indique a data da reunião.');
  const ano = Number(String(data).slice(0, 4));
  // Reunião em janeiro–junho: contas do ano anterior e orçamento do próprio ano.
  const anoContas = String(Number(String(data).slice(5, 7)) <= 6 ? ano - 1 : ano);
  const anoOrcamento = String(Number(anoContas) + 1);
  const pontos = tipo === 'ordinaria' ? [
    pontoNovo('contas', `Apresentação e aprovação das contas de ${anoContas}`, true),
    { ...pontoNovo('orcamento', `Orçamento ordinário para ${anoOrcamento}`, true), seccoes: seccoesOrcamento() },
    { ...pontoNovo('administracao', 'Eleição da administração', true), listas: [], votosListas: {} },
  ] : [];
  const r = {
    id: uid('reuniao'), tipoDoc: TIPO_DOC, tipo, data, hora, hora2, local,
    anoContas, anoOrcamento, estado: 'preparacao',
    presencas: {}, pontos,
    publicacao: { convocatoria: false, orcamento: false, resultados: false, ata: false },
    ata: null, criadoPor: operatorName || null, criadoEm: Date.now(), atualizadoEm: Date.now(),
  };
  await store.setDoc('meta', r);
  return r;
}

export function pontoNovo(tipo, titulo, comVotacao = true, descricao = '') {
  return { id: uid('p'), tipo, titulo, descricao, comVotacao, votos: {}, resultadoConfirmado: null, descricaoVoto: '', comentarios: '' };
}

function seccoesOrcamento() {
  return [
    { id: 'despesas', titulo: 'Despesas previstas por rúbrica', votos: {}, resultadoConfirmado: null, descricaoVoto: '', comentarios: '' },
    { id: 'quotas', titulo: 'Quotas ordinárias', votos: {}, resultadoConfirmado: null, descricaoVoto: '', comentarios: '' },
    { id: 'outras', titulo: 'Outras receitas e despesas manuais', votos: {}, resultadoConfirmado: null, descricaoVoto: '', comentarios: '' },
  ];
}

export async function guardar(r) {
  r.atualizadoEm = Date.now();
  // limpa undefined (o Firestore não aceita)
  const limpo = JSON.parse(JSON.stringify(r, (k, v) => (v === undefined ? null : v)));
  await store.setDoc('meta', limpo);
  return limpo;
}

export async function apagar(id) {
  const r = await obter(id);
  if (!r) return;
  if (r.ata?.estado === 'assinada') throw new Error('Não é possível apagar uma reunião com ata assinada.');
  await store.deleteDoc('meta', id);
}

// ───────────────────────── PRESENÇAS E VOTOS ─────────────────────────

/** Frações ativas ordenadas pela ordem do prédio, com letra. */
export async function fracoes() {
  const ts = (await store.listDocs('tenants')).filter(t => !t.inativoEm && t.fraction);
  return ts.sort((a, b) => compararFracao(a.fraction, b.fraction))
    .map(t => ({ id: t.id, fraction: t.fraction, letra: letraFracao(t.fraction, t.letra) || '', name: t.name || '' }));
}

/** Frações que podem votar: presentes ou representadas. */
export function votantes(r, lista) {
  return lista.filter(f => ['presente', 'representada'].includes(r.presencas?.[f.id]?.estado));
}

export function quorum(r, lista) {
  const n = votantes(r, lista).length;
  return { presentes: n, total: lista.length, maioria: n > lista.length / 2 };
}

/**
 * Resultado de uma votação simples (A favor / Contra / Abstenção).
 * @returns {{favor:number, contra:number, abstencao:number, porVotar:number, estado:'aprovado'|'rejeitado'|'empate'|'incompleto', texto:string}}
 */
export function resultadoSimples(votos, idsVotantes) {
  let favor = 0, contra = 0, abstencao = 0, porVotar = 0;
  for (const id of idsVotantes) {
    const v = votos?.[id];
    if (v === 'favor') favor++; else if (v === 'contra') contra++; else if (v === 'abstencao') abstencao++; else porVotar++;
  }
  let estado, texto;
  if (!idsVotantes.length) { estado = 'incompleto'; texto = 'Sem frações presentes'; }
  else if (porVotar > 0 && favor + contra + abstencao === 0) { estado = 'incompleto'; texto = 'Por votar'; }
  else if (favor > contra) {
    estado = 'aprovado';
    texto = (contra === 0 && abstencao === 0 && porVotar === 0)
      ? `Aprovado por unanimidade · ${favor} voto${favor === 1 ? '' : 's'}`
      : `Aprovado por maioria · ${favor} a favor, ${contra} contra, ${abstencao} abst.`;
  } else if (contra > favor) {
    estado = 'rejeitado';
    texto = `Rejeitado · ${favor} a favor, ${contra} contra, ${abstencao} abst.`;
  } else { estado = 'empate'; texto = `Empate · ${favor} a favor, ${contra} contra, ${abstencao} abst. · decisão da assembleia`; }
  if (porVotar > 0 && estado !== 'incompleto') texto += ` · ${porVotar} por votar`;
  return { favor, contra, abstencao, porVotar, estado, texto };
}

/** Resultado da eleição com 2+ listas. */
export function resultadoListas(ponto, idsVotantes) {
  const listas = ponto.listas || [];
  const cont = Object.fromEntries(listas.map(l => [l.id, 0]));
  let abstencao = 0, porVotar = 0;
  for (const id of idsVotantes) {
    const v = ponto.votosListas?.[id];
    if (v === 'abstencao') abstencao++; else if (v && v in cont) cont[v]++; else porVotar++;
  }
  const ordem = listas.map(l => ({ ...l, votos: cont[l.id] })).sort((a, b) => b.votos - a.votos);
  let estado = 'incompleto', vencedora = null, texto = 'Por votar';
  if (ordem.length && ordem[0].votos > 0) {
    if (ordem[1] && ordem[1].votos === ordem[0].votos) {
      estado = 'empate'; texto = `Empate entre ${ordem.filter(l => l.votos === ordem[0].votos).map(l => l.nome).join(' e ')} · decisão da assembleia`;
    } else {
      estado = 'aprovado'; vencedora = ordem[0].id;
      texto = `Eleita a ${ordem[0].nome} · ${ordem[0].votos} votos (${ordem.slice(1).map(l => `${l.nome}: ${l.votos}`).join(', ') || 'lista única'}${abstencao ? `, abst.: ${abstencao}` : ''})`;
    }
  }
  if (porVotar > 0 && estado !== 'incompleto') texto += ` · ${porVotar} por votar`;
  return { contagem: cont, abstencao, porVotar, estado, vencedora, texto, ordem };
}

/** Resultado de um ponto (qualquer tipo) já com a confirmação da administração. */
export function resultadoPonto(ponto, idsVotantes) {
  if (ponto.tipo === 'orcamento') {
    const secs = (ponto.seccoes || []).map(s => ({ ...s, calc: resultadoSimples(s.votos, idsVotantes) }));
    const conf = secs.map(s => s.resultadoConfirmado);
    let estado = 'incompleto';
    if (conf.every(c => c === 'aprovado')) estado = 'aprovado';
    else if (conf.some(c => c === 'rejeitado')) estado = conf.every(c => c) ? 'parcial' : 'parcial';
    else if (conf.some(c => c === 'aprovado')) estado = 'parcial';
    const decidido = conf.length > 0 && conf.every(c => c);
    const rejeitadas = secs.filter(s => s.resultadoConfirmado === 'rejeitado').map(s => s.titulo.toLowerCase());
    const texto = estado === 'aprovado' ? 'Aprovado (todas as secções)'
      : decidido && rejeitadas.length < secs.length ? `Aprovado, exceto: ${rejeitadas.join('; ')}`
      : decidido ? 'Rejeitado' : estado === 'parcial' ? 'Parcialmente votado' : 'Por votar';
    return { estado, decidido, seccoes: secs, texto };
  }
  if (!ponto.comVotacao) return { estado: 'informativo', texto: 'Sem votação' };
  if (ponto.tipo === 'administracao' && (ponto.listas || []).length > 1) {
    const c = resultadoListas(ponto, idsVotantes);
    return { ...c, estadoConfirmado: ponto.resultadoConfirmado };
  }
  const c = resultadoSimples(ponto.votos, idsVotantes);
  return { ...c, estadoConfirmado: ponto.resultadoConfirmado };
}

// ───────────────────────── ATA ─────────────────────────

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataExtenso = (iso) => { const [a, m, d] = String(iso).split('-').map(Number); return `${d} de ${MESES[m - 1]} de ${a}`; };
const n2 = (n) => String(n).padStart(2, '0');

function nomesVotos(votos, lista, valor) {
  return lista.filter(f => votos?.[f.id] === valor).map(f => f.fraction).join(', ');
}

function textoVotacao(votos, lista, idsVotantes, confirmado) {
  const c = resultadoSimples(votos, idsVotantes);
  const decidido = confirmado || c.estado;
  if (!confirmado && c.favor + c.contra + c.abstencao === 0) return 'não votado';
  if (decidido === 'aprovado' && c.contra === 0 && c.abstencao === 0) return `aprovado por unanimidade (${c.favor} votos a favor)`;
  const contra = nomesVotos(votos, lista, 'contra'), abst = nomesVotos(votos, lista, 'abstencao');
  const det = `${c.favor} votos a favor, ${c.contra} contra${contra ? ` (${contra})` : ''} e ${c.abstencao} abstenção${c.abstencao === 1 ? '' : 'ões'}${abst ? ` (${abst})` : ''}`;
  return decidido === 'aprovado' ? `aprovado por maioria (${det})` : decidido === 'rejeitado' ? `rejeitado (${det})` : `sem decisão (${det})`;
}

/**
 * Gera o texto da ata provisória (HTML simples), no formato da ata de 2025.
 * @param {object} r reunião
 * @param {object} cond meta/condominio (morada)
 */
export function gerarAta(r, lista, cond = {}) {
  const ids = votantes(r, lista).map(f => f.id);
  const ausentes = lista.filter(f => !ids.includes(f.id)).map(f => f.fraction);
  const repres = lista.filter(f => r.presencas?.[f.id]?.estado === 'representada')
    .map(f => `${f.fraction}${r.presencas[f.id].por ? ` (representada por ${esc(r.presencas[f.id].por)})` : ''}`);
  const morada = cond?.morada ? `${esc(cond.morada)}${cond.codigoPostal ? `, ${esc(cond.codigoPostal)} ${esc(cond.localidade || '')}` : ''}` : 'Avenida Amália Rodrigues n.º 24, 2650-437 Amadora';
  const p = [];
  p.push(`<p>No dia ${dataExtenso(r.data)}, pelas ${esc(r.hora)} horas, nos termos do Art. 1432 do Código Civil, realizou-se a Assembleia Geral ${r.tipo === 'extraordinaria' ? 'extraordinária ' : ''}do condomínio do edifício sito na ${morada}, da qual se lavra a presente Ata.</p>`);
  p.push(`<p>Estiveram presentes ou representadas ${ids.length} das ${lista.length} frações${ausentes.length ? ` (com a exceção de: ${ausentes.join(', ')})` : ' (todas as frações)'}${repres.length ? `; frações representadas: ${repres.join('; ')}` : ''}, na sequência de tempestiva convocatória, ${ids.length > lista.length / 2 ? 'estando, portanto, reunida a maioria das frações' : 'não estando reunida a maioria das frações'}.</p>`);
  r.pontos.forEach((pt, i) => {
    const n = `Ponto ${n2(i + 1)}`;
    let corpo = pt.descricao ? `<p>${esc(pt.descricao)}</p>` : '';
    if (pt.tipo === 'orcamento') {
      const partes = (pt.seccoes || []).map(s => `${s.titulo.toLowerCase()}: ${textoVotacao(s.votos, lista, ids, s.resultadoConfirmado)}${s.descricaoVoto ? `. ${esc(s.descricaoVoto)}` : ''}${s.comentarios ? ` Observações: ${esc(s.comentarios)}` : ''}`);
      corpo += `<p>O orçamento foi votado por secções — ${partes.join('; ')}.</p>`;
    } else if (pt.tipo === 'administracao' && (pt.listas || []).length) {
      const listas = pt.listas.map(l => `${esc(l.nome)} (${l.empresa ? esc(l.empresa) : lista.filter(f => (l.membros || []).includes(f.id)).map(f => f.fraction).join(', ')})`);
      if (pt.listas.length === 1) {
        corpo += `<p>Foi apresentada uma lista única: ${listas[0]}. Levada a votação, foi ${textoVotacao(pt.votos, lista, ids, pt.resultadoConfirmado)}.</p>`;
      } else {
        const c = resultadoListas(pt, ids);
        corpo += `<p>Foram apresentadas ${pt.listas.length} listas: ${listas.join('; ')}. ${c.estado === 'aprovado' ? `Foi eleita a ${esc(c.ordem[0].nome)}, com ${c.ordem[0].votos} votos (${c.ordem.slice(1).map(l => `${esc(l.nome)}: ${l.votos}`).join(', ')}${c.abstencao ? `; ${c.abstencao} abstenção${c.abstencao === 1 ? '' : 'ões'}` : ''}).` : esc(c.texto) + '.'}</p>`;
      }
      if (pt.descricaoVoto) corpo += `<p>${esc(pt.descricaoVoto)}</p>`;
    } else if (pt.comVotacao) {
      corpo += `<p>Levado a votação, foi ${textoVotacao(pt.votos, lista, ids, pt.resultadoConfirmado)}.${pt.descricaoVoto ? ` ${esc(pt.descricaoVoto)}` : ''}</p>`;
    } else {
      corpo += pt.descricaoVoto ? `<p>${esc(pt.descricaoVoto)}</p>` : '';
    }
    if (pt.comentarios && pt.tipo !== 'orcamento') corpo += `<p>Observações: ${esc(pt.comentarios)}</p>`;
    p.push(`<h3>${n} - ${esc(pt.titulo)}</h3>${corpo || '<p>—</p>'}`);
  });
  p.push('<p>Sem mais nenhum assunto a discutir, foi dada por terminada a Assembleia Geral e em relação à qual se lavra esta Ata para leitura e assinatura de todos os presentes, signatários abaixo.</p>');
  p.push(`<div class="ata-assin">${lista.map(f => `<div><b>${esc(f.fraction)}</b><span></span></div>`).join('')}</div>`);
  p.push(`<p class="ata-anexos">Anexos: I · Quadro resumo do exercício de ${esc(r.anoContas)} · II · Posição bancária e movimentos de ${esc(r.anoContas)} · III · Quotização de ${esc(r.anoContas)} · IV · Despesas correntes de ${esc(r.anoContas)} · V · Orçamento de ${esc(r.anoOrcamento)}.</p>`);
  return p.join('\n');
}

// ───────────────────────── PUBLICAÇÃO NO PORTAL ─────────────────────────

/**
 * Copia para meta/config.assembleiaPublica só o que está marcado para publicar.
 * Sem nomes de pessoas: frações e números agregados.
 */
export async function publicar(r, ctx = {}) {
  const lista = ctx.lista || await fracoes();
  const ids = votantes(r, lista).map(f => f.id);
  const pub = r.publicacao || {};
  const out = {
    reuniaoId: r.id, tipo: r.tipo, data: r.data, hora: r.hora, hora2: r.hora2 || null, local: r.local,
    anoContas: r.anoContas, anoOrcamento: r.anoOrcamento, estado: r.estado, atualizadoEm: new Date().toISOString(),
    convocatoria: pub.convocatoria ? { ordemTrabalhos: r.pontos.map(p => p.titulo) } : null,
    orcamento: null, resultados: null, ata: null,
  };
  if (pub.orcamento && ctx.orcamento) out.orcamento = ctx.orcamento;
  if (pub.resultados) {
    out.resultados = {
      presentes: ids.length, total: lista.length,
      pontos: r.pontos.map(pt => {
        const res = resultadoPonto(pt, ids);
        if (pt.tipo === 'orcamento') {
          const nRej = res.seccoes.filter(s => s.resultadoConfirmado === 'rejeitado').length;
          const estOrc = res.estado === 'aprovado' ? 'aprovado' : res.decidido ? (nRej === res.seccoes.length ? 'rejeitado' : 'parcial') : null;
          return { titulo: pt.titulo, texto: res.texto, estado: estOrc, descricao: pt.descricaoVoto || '', seccoes: res.seccoes.map(s => ({ titulo: s.titulo, texto: s.resultadoConfirmado ? `${s.resultadoConfirmado === 'aprovado' ? 'Aprovada' : 'Rejeitada'} · ${s.calc.favor} a favor, ${s.calc.contra} contra, ${s.calc.abstencao} abst.` : 'Por votar', estado: s.resultadoConfirmado || null })) };
        }
        if (pt.tipo === 'administracao' && (pt.listas || []).length) {
          const venc = pt.listas.length > 1 ? pt.listas.find(l => l.id === (pt.resultadoConfirmado || res.vencedora)) : (pt.resultadoConfirmado === 'aprovado' ? pt.listas[0] : null);
          const membros = venc ? (venc.empresa || lista.filter(f => (venc.membros || []).includes(f.id)).map(f => f.fraction).join(' e ')) : null;
          return { titulo: pt.titulo, texto: venc ? `Eleita: ${membros}` : res.texto, estado: venc ? 'aprovado' : null, descricao: pt.descricaoVoto || '' };
        }
        return { titulo: pt.titulo, texto: pt.comVotacao ? (pt.resultadoConfirmado ? `${pt.resultadoConfirmado === 'aprovado' ? 'Aprovado' : 'Rejeitado'} · ${res.favor} a favor, ${res.contra} contra, ${res.abstencao} abst.` : res.texto) : 'Informativo', estado: pt.comVotacao ? (pt.resultadoConfirmado || null) : 'informativo', descricao: pt.descricaoVoto || '' };
      }),
    };
  }
  if (pub.ata && r.ata?.texto) out.ata = { texto: r.ata.texto, estado: r.ata.estado, assinadaEm: r.ata.assinadaEm || null };
  const limpo = JSON.parse(JSON.stringify(out, (k, v) => (v === undefined ? null : v)));
  await store.atualizarCampo('meta', 'config', ['assembleiaPublica'], limpo);
  return limpo;
}

/** Dados do orçamento proposto para o portal (frações e valores, sem nomes). */
export function orcamentoParaPortal(dadosSeguinte, lista) {
  if (!dadosSeguinte) return null;
  const porId = Object.fromEntries(lista.map(f => [f.id, f]));
  return {
    ano: dadosSeguinte.ano, versao: dadosSeguinte.versao, estado: dadosSeguinte.estado, incrementoPct: dadosSeguinte.incrementoPct,
    totais: {
      saldoBancarioInicial: dadosSeguinte.totais?.saldoBancarioInicial ?? dadosSeguinte.totais?.saldoInicial ?? 0,
      receitasTotal: dadosSeguinte.totais?.receitasTotal || 0, valorAnualQuotas: dadosSeguinte.totais?.valorAnualQuotas || 0,
      despesasTotal: dadosSeguinte.totais?.despesasTotal || 0, resultadoEsperado: dadosSeguinte.totais?.resultadoEsperado || 0,
    },
    despesas: (dadosSeguinte.despesas || []).map(d => ({ nome: d.nome, valor_centimos: d.valor_centimos, anterior_centimos: d.realizadoAnoAnt_centimos ?? null,
      estado: d.estado || (dadosSeguinte.despesasRejeitadas && !d.manual ? 'rejeitado' : null) })),
    outrasReceitas: (dadosSeguinte.outrasReceitas || []).map(o => ({ nome: o.descricao || 'Receita', valor_centimos: o.valor_centimos || 0, estado: o.estado || null })),
    quotas: (dadosSeguinte.quotas || []).map(q => ({ tenantId: q.tenantId, fraction: q.fraction, letra: porId[q.tenantId]?.letra || '', permilage: q.permilage, anterior_centimos: q.mensalAnt_centimos, proposta_centimos: q.mensal_centimos })),
  };
}

/**
 * v2.28.27 · Leva para o orçamento (rascunho) o resultado da assembleia:
 *  - estado de cada secção (rejeitada → as linhas deixam de contar nos totais);
 *  - pontos acrescentados com impacto no orçamento: aprovados entram como
 *    despesa manual / outra receita com `origem`; rejeitados ou anulados saem.
 * @returns {Promise<{ok:boolean, motivo?:string}>}
 */
export async function sincronizarOrcamento(r, orcamentoMod) {
  const orc = await orcamentoMod.obterAtivo(r.anoOrcamento);
  if (!orc) return { ok: false, motivo: 'sem-orcamento' };
  const pt = (r.pontos || []).find(p => p.tipo === 'orcamento');
  const seccoes = Object.fromEntries((pt?.seccoes || []).map(s => [s.id, s.resultadoConfirmado || null]));
  const assembleia = { reuniaoId: r.id, data: r.data, seccoes };
  const daReuniao = (l) => l.origem?.reuniaoId === r.id;
  const manuais = (orc.despesas?.manuais || []).filter(l => !daReuniao(l));
  const receitas = (orc.outrasReceitas || []).filter(l => !daReuniao(l));
  for (const p of (r.pontos || [])) {
    const imp = p.impacto;
    if (p.tipo !== 'livre' || !p.comVotacao || p.resultadoConfirmado !== 'aprovado' || !imp?.tipo || !imp.valor_centimos) continue;
    const n = r.pontos.indexOf(p) + 1;
    const linha = { id: `asm_${p.id}`, descricao: imp.descricao || p.titulo, valor_centimos: imp.valor_centimos,
      origem: { reuniaoId: r.id, pontoId: p.id, ponto: n, data: r.data } };
    (imp.tipo === 'receita' ? receitas : manuais).push(linha);
  }
  const igual = JSON.stringify(orc.assembleia || null) === JSON.stringify(assembleia)
    && JSON.stringify(orc.despesas?.manuais || []) === JSON.stringify(manuais)
    && JSON.stringify(orc.outrasReceitas || []) === JSON.stringify(receitas);
  if (igual) return { ok: true };
  if (orc.estado !== 'rascunho') return { ok: false, motivo: 'aprovado' };
  await orcamentoMod.atualizar(orc.id, { assembleia, outrasReceitas: receitas, despesas: { ...orc.despesas, manuais } });
  return { ok: true };
}

/** Lê o que está publicado (portal). */
export async function lerPublico() {
  try { const cfg = await store.lerDocDireto('meta', 'config'); if (cfg?.assembleiaPublica) return cfg.assembleiaPublica; } catch (e) { /* segue */ }
  const c = await store.getDoc('meta', 'config');
  return c?.assembleiaPublica || null;
}

export { formatMoney };
