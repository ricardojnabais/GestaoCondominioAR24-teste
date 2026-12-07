/**
 * v2.28.29 · Anexos da ata (as tabelas aprovadas na assembleia).
 *   I   · Quadro resumo do exercício (ano das contas)
 *   II  · Posição bancária e movimentos (Pagamentos › Situação bancária do ano das contas)
 *   III · Quotização (ano das contas)
 *   IV  · Despesas correntes por rúbrica (ano das contas)
 *   V   · Orçamento do ano seguinte, como foi votado
 * Devolve HTML para juntar à ata na impressão / PDF e no Word.
 */
import * as reuniao from './reuniao.js';
import * as saldoBanco from './saldo-banco.js';
import { formatMoney, formatDate } from '../utils/format.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const m = (v) => (v == null ? '—' : formatMoney(v));

function cab(num, titulo, sub) {
  return `<div class="anexo"><div class="anexo-num">Anexo ${num}</div><h2>${esc(titulo)}</h2>${sub ? `<p class="anexo-sub">${sub}</p>` : ''}`;
}

/** @param {object} r reunião · @param {Array} lista frações (com letra) */
export async function gerarAnexos(r) {
  const ano = r.anoContas;
  const d = await reuniao.prepararDados(ano);
  const ex = d.exercicio;
  const partes = [];

  // ── I · Quadro resumo ──
  const res = ex.resultado || {};
  partes.push(`${cab('I', `Quadro resumo do exercício de ${ano}`, 'Receitas e despesas realizadas, comparadas com o orçamento.')}
    <table><thead><tr><th>Receitas</th><th class="n">Orçamentado</th><th class="n">Realizado</th></tr></thead><tbody>
      ${ex.receitas.linhas.map(l => `<tr><td>${esc(l.nome)}</td><td class="n">${m(l.orcado_centimos)}</td><td class="n">${m(l.real_centimos)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total de receitas</td><td class="n">${m(ex.receitas.orcadoTotal_centimos)}</td><td class="n">${m(ex.receitas.total_centimos)}</td></tr></tfoot></table>
    <table><thead><tr><th>Despesas</th><th class="n">Orçamentado</th><th class="n">Realizado</th></tr></thead><tbody>
      <tr><td>Despesas correntes (detalhe no Anexo IV)</td><td class="n">${m(ex.despesas.orcadoTotal_centimos)}</td><td class="n">${m(ex.despesas.total_centimos)}</td></tr>
    </tbody></table>
    <table><tbody>
      <tr><td>Saldo bancário a 1 de janeiro de ${ano}</td><td class="n">${m(res.saldoInicial_centimos)}</td></tr>
      <tr><td>Resultado do exercício (receitas − despesas)</td><td class="n">${m(res.exercicio_centimos)}</td></tr>
      <tr class="tot"><td>Saldo esperado a 31 de dezembro de ${ano}</td><td class="n">${m(res.real_centimos)}</td></tr>
    </tbody></table>
    ${ex.creditos?.totais?.emitido ? `<table><thead><tr><th>Notas de crédito (não são saída de dinheiro)</th><th class="n">Valor</th></tr></thead><tbody>
      <tr><td>Emitidas em ${ano}</td><td class="n">${m(ex.creditos.totais.emitidoAno)}</td></tr>
      <tr><td>Usadas em ${ano}</td><td class="n">${m(ex.creditos.totais.usadoAno)}</td></tr>
      <tr><td>Crédito disponível para os anos seguintes</td><td class="n">${m(ex.creditos.totais.disponivel)}</td></tr></tbody></table>` : ''}
  </div>`);

  // ── II · Posição bancária e movimentos ──
  let mov = null;
  try { mov = await saldoBanco.movimentosAno(ano); } catch (e) { console.warn('[anexos] movimentos:', e); }
  if (mov) {
    const poup = mov.saldoConhecido?.contaPoupanca_centimos;
    partes.push(`${cab('II', `Posição bancária e movimentos de ${ano}`, `Movimentos da secção Situação bancária${mov.marco ? ` (apenas a partir de ${formatDate(mov.marco.dataInicio)}, início da gestão na app)` : ''}.`)}
      <table><tbody>
        <tr><td>Saldo inicial da conta à ordem</td><td class="n">${m(mov.saldoInicial)}</td></tr>
        <tr><td>+ Entradas</td><td class="n">${m(mov.receitas)}</td></tr>
        <tr><td>− Saídas</td><td class="n">${m(mov.despesas)}</td></tr>
        <tr class="tot"><td>Saldo da conta à ordem${String(new Date().getFullYear()) === String(ano) ? ' (à data)' : ` a 31/12/${ano}`}</td><td class="n">${m(mov.saldo)}</td></tr>
        ${poup != null ? `<tr><td>Conta poupança${mov.saldoConhecido?.data ? ` (registo de ${formatDate(mov.saldoConhecido.data)})` : ''}</td><td class="n">${m(poup)}</td></tr>` : ''}
      </tbody></table>
      <table class="mov"><thead><tr><th>Data</th><th>Descrição</th><th class="n">Valor</th><th class="n">Saldo</th></tr></thead><tbody>
        ${mov.movimentos.length ? mov.movimentos.map(x => `<tr${x.cancelado ? ' class="anul"' : ''}><td>${esc(formatDate(x.data))}</td><td>${esc(x.descricao || '')}<div class="det">${esc(x.detalhe || '')}${x.cancelado ? ' · anulado' : ''}</div></td><td class="n">${x.valor >= 0 ? '+' : '−'} ${m(Math.abs(x.valor))}</td><td class="n">${m(x.saldoApos)}</td></tr>`).join('') : '<tr><td colspan="4">Sem movimentos.</td></tr>'}
      </tbody></table>
    </div>`);
  }

  // ── III · Quotização ──
  const q = d.quotas;
  partes.push(`${cab('III', `Quotização de ${ano}`, 'Quota mensal, valor pago e valor em dívida por fração.')}
    <table><thead><tr><th>Fração</th><th class="n">Quota mensal</th><th class="n">Previsto no ano</th><th class="n">Pago</th><th class="n">Em dívida</th></tr></thead><tbody>
      ${q.linhas.map(l => `<tr><td>${esc(l.fraction)}</td><td class="n">${m(l.quotaMensal_centimos)}</td><td class="n">${m(l.previstoAno_centimos)}</td><td class="n">${m(l.pago_centimos)}</td><td class="n">${m(l.emDividaAteDez_centimos)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total</td><td class="n">${m(q.totais.quotaMensal_centimos)}</td><td class="n">${m(q.totais.previstoAno_centimos)}</td><td class="n">${m(q.totais.pago_centimos)}</td><td class="n">${m(q.totais.emDividaAteDez_centimos)}</td></tr></tfoot></table>
  </div>`);

  // ── IV · Despesas correntes ──
  partes.push(`${cab('IV', `Despesas correntes de ${ano}`, 'Despesas pagas por rúbrica, comparadas com o orçamento.')}
    <table><thead><tr><th>Rúbrica</th><th class="n">Orçamentado</th><th class="n">Realizado</th><th class="n">Desvio</th></tr></thead><tbody>
      ${ex.despesas.linhas.map(l => `<tr><td>${esc(l.nome)}</td><td class="n">${m(l.orcado_centimos)}</td><td class="n">${m(l.real_centimos)}</td><td class="n">${m(l.desvio_centimos)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td>Total</td><td class="n">${m(ex.despesas.orcadoTotal_centimos)}</td><td class="n">${m(ex.despesas.total_centimos)}</td><td class="n">${m((ex.despesas.orcadoTotal_centimos || 0) - (ex.despesas.total_centimos || 0))}</td></tr></tfoot></table>
  </div>`);

  // ── V · Orçamento do ano seguinte ──
  const os = d.orcamentoSeguinte;
  if (os) {
    const pt = (r.pontos || []).find(p => p.tipo === 'orcamento');
    const est = Object.fromEntries((pt?.seccoes || []).map(s => [s.id, s.resultadoConfirmado]));
    const lbl = (k) => est[k] === 'aprovado' ? ' <span class="ok">(aprovado)</span>' : est[k] === 'rejeitado' ? ' <span class="rej">(rejeitado)</span>' : '';
    const t = os.totais || {};
    const despNorm = os.despesas.filter(x => !x.manual);
    const outras = [...(os.outrasReceitas || []).map(o => ({ sinal: '+', nome: o.descricao || 'Receita', v: o.valor_centimos, e: o.estado, origem: o.origem })),
      ...os.despesas.filter(x => x.manual).map(x => ({ sinal: '−', nome: x.nome, v: x.valor_centimos, e: x.estado, origem: x.origem }))];
    partes.push(`${cab('V', `Orçamento de ${r.anoOrcamento}`, `Versão ${os.versao || 1}${os.estado === 'aprovado' ? ' · aprovada' : ''}. As linhas rejeitadas na assembleia aparecem riscadas e não contam nos totais.`)}
      <h3>Despesas previstas por rúbrica${lbl('despesas')}</h3>
      <table${est.despesas === 'rejeitado' ? ' class="rejt"' : ''}><thead><tr><th>Rúbrica</th><th class="n">Realizado ${ano}</th><th class="n">Previsto ${r.anoOrcamento}</th></tr></thead><tbody>
        ${despNorm.map(x => `<tr><td>${esc(x.nome)}</td><td class="n">${m(x.realizadoAnoAnt_centimos)}</td><td class="n">${m(x.valor_centimos)}</td></tr>`).join('')}
      </tbody></table>
      ${outras.length ? `<h3>Outras receitas e despesas${lbl('outras')}</h3><table><tbody>
        ${outras.map(o => `<tr${o.e === 'rejeitado' ? ' class="anul"' : ''}><td>${o.sinal} ${esc(o.nome)}${o.origem ? ` <span class="ok">(aprovado no ponto ${o.origem.ponto})</span>` : ''}</td><td class="n">${m(o.v)}</td></tr>`).join('')}
      </tbody></table>` : ''}
      <h3>Quotas mensais por fração${lbl('quotas')}</h3>
      <table${est.quotas === 'rejeitado' ? ' class="rejt"' : ''}><thead><tr><th>Fração</th><th class="n">Permilagem</th><th class="n">Quota ${ano}</th><th class="n">Quota ${r.anoOrcamento}</th></tr></thead><tbody>
        ${os.quotas.map(x => `<tr><td>${esc(x.fraction)}</td><td class="n">${x.permilage}‰</td><td class="n">${m(x.mensalAnt_centimos)}</td><td class="n">${m(x.mensal_centimos)}</td></tr>`).join('')}
      </tbody></table>
      <table><tbody>
        <tr><td>Saldo bancário esperado a 1 de janeiro de ${r.anoOrcamento}</td><td class="n">${m(t.saldoBancarioInicial ?? t.saldoInicial)}</td></tr>
        <tr><td>+ Receitas previstas</td><td class="n">${m(t.receitasTotal)}</td></tr>
        <tr><td>− Despesas previstas</td><td class="n">${m(t.despesasTotal)}</td></tr>
        <tr class="tot"><td>Resultado esperado</td><td class="n">${m(t.resultadoEsperado)}</td></tr>
      </tbody></table>
    </div>`);
  }
  return partes.join('\n');
}

export const ESTILO_ANEXOS = `.anexo{page-break-before:always;break-before:page}.anexo-num{font-size:9pt;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#1E54C7}
.anexo h2{font-size:13pt;margin:2px 0 4px}.anexo-sub{font-size:9.5pt;color:#555;margin:0 0 8px}.anexo h3{font-size:10.5pt;margin:12px 0 4px}
.anexo table{width:100%;border-collapse:collapse;font-size:9.5pt;margin:6px 0 10px}.anexo th,.anexo td{border:1px solid #bbb;padding:3px 6px;vertical-align:top}
.anexo th{background:#EEF3FF;text-align:left}.anexo .n{text-align:right;white-space:nowrap}.anexo tfoot td,.anexo tr.tot td{font-weight:700;background:#F5F7FB}
.anexo .det{font-size:8.5pt;color:#666}.anexo tr.anul td{text-decoration:line-through;color:#888}.anexo table.rejt td{text-decoration:line-through;color:#888}
.anexo .ok{color:#1B7A3E;font-weight:700}.anexo .rej{color:#B42318;font-weight:700}.anexo table.mov{font-size:8.5pt}`;
