/**
 * Export Excel · Preparação da Reunião de Condomínio · v2.12
 *
 * Gera o ficheiro a enviar a todos os condóminos, seguindo a estrutura do
 * ficheiro de contas usado até aqui (Exercício / Orçamento / Quotas / Despesas /
 * quotizações extraordinárias / Permilagens), mais uma folha dedicada aos
 * pagamentos em atraso.
 *
 * Folhas:
 *   1. Exercício AAAA            · receitas, despesas, valores em dívida, sumário, conta
 *   2. Orçamento AAAA (Prev×Real) · previsto vs real por rubrica
 *   3. Orçamento AAAA+1          · proposta (receitas, despesas, quotas por fração)
 *   4. Pagamentos em Atraso       · por fração, com detalhe (destacado a vermelho)
 *   5. Quotas AAAA                · matriz fração × mês (atrasos a vermelho)
 *   6. Quotas Extraordinárias     · um bloco por plano (pago / em atraso / a vencer)
 *   7. Despesas AAAA              · matriz mês × rúbrica + custo médio
 *   8. Permilagens
 *
 * Recebe os dados já calculados por reuniao.prepararDados() → o Excel mostra
 * exatamente os mesmos números que o ecrã.
 */

import { finalizarLivro } from './excel-estilo.js';
import { garantirExcelJS } from '../utils/vendor.js';

const MESES_LONG = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const CABECALHO = 'Condomínio Av. Amália Rodrigues, 24';

const C = {
  PRIMARY: 'FF1E54C7', PRIMARY_DK: 'FF1640A0', PRIMARY_LT: 'FFD6E2F8',
  GREEN_LT: 'FFD1FAE5', GREEN_DK: 'FF047857',
  RED: 'FFEF4444', RED_LT: 'FFFEE2E2', RED_DK: 'FFB91C1C',
  AMBER_LT: 'FFFEF3C7', AMBER_DK: 'FF92400E',
  BLUE_LT: 'FFDBEAFE', GRAY_50: 'FFF8FAFC', GRAY_300: 'FFCBD5E1',
  MUTED: 'FF64748B', WHITE: 'FFFFFFFF', TEXT: 'FF14182E',
};
const EUR = '#,##0.00 €;[Red]-#,##0.00 €';
const eur = (c) => Math.round(c || 0) / 100;
const txtEur = (c) => (Math.round(c || 0) / 100).toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

// ───────────────────────── API ─────────────────────────

/**
 * @param {Object} d - resultado de reuniao.prepararDados()
 * @param {{incluirNomes?: boolean, ExcelJS?: any, onBuffer?: (buf, filename) => any}} [opts]
 */
export async function exportarReuniao(d, opts = {}) {
  if (!opts.ExcelJS) await garantirExcelJS();
  const ExcelJS = opts.ExcelJS || (typeof window !== 'undefined' ? window.ExcelJS : globalThis.ExcelJS);
  if (!ExcelJS) throw new Error('ExcelJS não está disponível.');
  const nomes = !!opts.incluirNomes;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Gestão do Condomínio AR24';
  wb.created = new Date();

  folhaExercicio(wb, d);
  folhaPrevReal(wb, d);
  folhaOrcamentoSeguinte(wb, d, nomes);
  folhaAtrasos(wb, d, nomes);
  folhaQuotas(wb, d, nomes);
  folhaExtraordinarias(wb, d, nomes);
  folhaDespesas(wb, d);
  folhaPermilagens(wb, d, nomes);

  wb.eachSheet(ws => { ws.pageSetup = { orientation: 'landscape' }; });
  finalizarLivro(wb, `Contas ${d.ano}`);   // v2.28.5 · estilo comum

  const filename = `Contas_Condominio_AR24_${d.ano}_Reuniao.xlsx`;
  const buf = await wb.xlsx.writeBuffer();
  if (opts.onBuffer) return opts.onBuffer(buf, filename);
  download(buf, filename);
  return filename;
}

function download(buf, filename) {
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ───────────────────────── HELPERS ─────────────────────────

const thin = (argb = C.GRAY_300) => ({ style: 'thin', color: { argb } });
const box = (argb) => ({ top: thin(argb), bottom: thin(argb), left: thin(argb), right: thin(argb) });
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function cabecalho(ws, titulo, span, subtitulo) {
  ws.mergeCells(1, 1, 1, span);
  Object.assign(ws.getCell(1, 1), { value: CABECALHO });
  ws.getCell(1, 1).font = { bold: true, size: 12, color: { argb: C.PRIMARY_DK } };
  ws.mergeCells(2, 1, 2, span);
  ws.getCell(2, 1).value = titulo;
  ws.getCell(2, 1).font = { bold: true, size: 15, color: { argb: C.PRIMARY } };
  ws.getRow(2).height = 22;
  ws.mergeCells(3, 1, 3, span);
  ws.getCell(3, 1).value = subtitulo || `Gerado em ${new Date().toLocaleString('pt-PT')}`;
  ws.getCell(3, 1).font = { italic: true, size: 9, color: { argb: C.MUTED } };
  return 5;
}

function seccao(ws, r, texto, span) {
  ws.mergeCells(r, 1, r, span);
  const c = ws.getCell(r, 1);
  c.value = texto;
  c.font = { bold: true, size: 12, color: { argb: C.WHITE } };
  c.fill = fill(C.PRIMARY_DK);
  ws.getRow(r).height = 20;
  return r + 1;
}

function header(ws, r, labels, startCol = 1) {
  labels.forEach((l, i) => {
    const c = ws.getCell(r, startCol + i);
    c.value = l;
    c.font = { bold: true, color: { argb: C.WHITE }, size: 10 };
    c.fill = fill(C.PRIMARY);
    c.border = box(C.PRIMARY_DK);
    c.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center', wrapText: true };
  });
  ws.getRow(r).height = 28;
  return r + 1;
}

/** Escreve uma linha; números em `eurCols` (1-based) recebem formato €. */
function linha(ws, r, valores, { eurCols = [], zebra = false, bold = false, startCol = 1 } = {}) {
  valores.forEach((v, i) => {
    const col = startCol + i;
    const c = ws.getCell(r, col);
    c.value = (v === undefined) ? null : v;
    c.border = box();
    c.font = { size: 10, bold, color: { argb: C.TEXT } };
    if (eurCols.includes(col) && typeof v === 'number') { c.numFmt = EUR; c.alignment = { horizontal: 'right' }; }
    if (zebra) c.fill = fill(C.GRAY_50);
  });
  return r + 1;
}

function total(ws, r, ncols, startCol = 1, bg = C.PRIMARY_LT, fg = C.PRIMARY_DK) {
  for (let i = startCol; i < startCol + ncols; i++) {
    const c = ws.getCell(r, i);
    c.font = { bold: true, size: 10, color: { argb: fg } };
    c.fill = fill(bg);
    c.border = { top: { style: 'medium', color: { argb: C.PRIMARY } }, bottom: { style: 'medium', color: { argb: C.PRIMARY } }, left: thin(C.PRIMARY), right: thin(C.PRIMARY) };
  }
}

function pintar(ws, r, c1, c2, bg, fg, bold = true) {
  for (let i = c1; i <= c2; i++) {
    const c = ws.getCell(r, i);
    c.fill = fill(bg);
    c.font = { ...(c.font || {}), bold, color: { argb: fg } };
  }
}

function nota(ws, r, texto, span) {
  ws.mergeCells(r, 1, r, span);
  const c = ws.getCell(r, 1);
  c.value = texto;
  c.font = { italic: true, size: 9, color: { argb: C.MUTED } };
  c.alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(r).height = Math.min(60, 14 * Math.ceil(String(texto).length / 110));
  return r + 1;
}

function ident(x, nomes) { return nomes && x.name ? `${x.fraction} · ${x.name}` : x.fraction; }
function mesRefLbl(mref) { const m = parseInt(String(mref).slice(5, 7), 10); return `${MESES[m - 1] || '?'}/${String(mref).slice(2, 4)}`; }

// ───────────────────────── 1. EXERCÍCIO ─────────────────────────

function folhaExercicio(wb, d) {
  const ws = wb.addWorksheet(`Exercício ${d.ano}`, { properties: { tabColor: { argb: C.PRIMARY } } });
  ws.getColumn(1).width = 62; ws.getColumn(2).width = 18; ws.getColumn(3).width = 18;
  const ex = d.exercicio;
  let r = cabecalho(ws, `Exercício ${d.ano}`, 3, `Situação à data de ${new Date(d.geradoEm).toLocaleDateString('pt-PT')}`);

  // Receitas
  r = seccao(ws, r, 'Receitas do exercício', 3);
  const rIni = r;
  r = linha(ws, r, ['Quotização ordinária recebida', eur(ex.receitas.quotas_centimos)], { eurCols: [2] });
  if (ex.receitas.quotasAnteriores_centimos) r = linha(ws, r, ['Quotas de anos anteriores recebidas no exercício', eur(ex.receitas.quotasAnteriores_centimos)], { eurCols: [2] });
  for (const e of ex.receitas.extraordinarias) r = linha(ws, r, [`Quotas extraordinárias · ${e.nome}`, eur(e.valor_centimos)], { eurCols: [2] });
  for (const o of ex.receitas.outros) r = linha(ws, r, [`${o.descricao}${o.data ? ` (${o.data})` : ''}`, eur(o.valor_centimos)], { eurCols: [2] });
  r = linha(ws, r, ['Total', eur(ex.receitas.total_centimos)], { eurCols: [2], bold: true }); total(ws, r - 1, 2);
  const totRec = r - 1;

  // Despesas
  r++;
  r = seccao(ws, r, 'Despesas do exercício pagas através de conta bancária', 3);
  for (const l of ex.despesas.linhas.filter(x => x.real_centimos)) r = linha(ws, r, [l.nome, eur(-l.real_centimos)], { eurCols: [2] });
  r = linha(ws, r, ['Total', eur(-ex.despesas.total_centimos)], { eurCols: [2], bold: true }); total(ws, r - 1, 2);

  // v2.28.19 · notas de crédito (informativo: não houve movimento de dinheiro)
  const cr = ex.creditos;
  if (cr && cr.porRubrica.some(l => l.emitidoAno || l.usadoAno || l.disponivel)) {
    r++;
    r = seccao(ws, r, 'Notas de crédito (sem movimento bancário)', 3);
    r = linha(ws, r, ['Rúbrica · emitido no ano / usado no ano', 'Disponível', null], { bold: true });
    for (const l of cr.porRubrica.filter(x => x.emitidoAno || x.usadoAno || x.disponivel)) {
      r = linha(ws, r, [`${l.nome} · ${(l.emitidoAno / 100).toFixed(2).replace('.', ',')} € / ${(l.usadoAno / 100).toFixed(2).replace('.', ',')} €`, eur(l.disponivel)], { eurCols: [2] });
    }
    r = linha(ws, r, ['Crédito disponível para pagamentos futuros', eur(cr.totais.disponivel)], { eurCols: [2], bold: true });
  }

  // Valores em dívida
  const at = d.atrasos;
  r++;
  r = seccao(ws, r, 'Valores em dívida (à data de hoje)', 3);
  if (!at.linhas.length) {
    r = linha(ws, r, ['Sem valores em dívida', 0], { eurCols: [2] });
  } else {
    if (at.totais.arrastadas_centimos) {
      r = linha(ws, r, ['Quotização em atraso de anos anteriores', eur(-at.totais.arrastadas_centimos)], { eurCols: [2] });
      pintar(ws, r - 1, 1, 2, C.RED_LT, C.RED_DK, false);
    }
    if (at.totais.quotas_centimos) {
      r = linha(ws, r, [`Quotas em atraso ${d.ano}`, eur(-at.totais.quotas_centimos)], { eurCols: [2] });
      pintar(ws, r - 1, 1, 2, C.RED_LT, C.RED_DK, false);
    }
    const porPlano = {};
    at.linhas.forEach(l => l.extra.forEach(x => { if (x.atraso_centimos) porPlano[x.plano] = (porPlano[x.plano] || 0) + x.atraso_centimos; }));
    for (const [p, v] of Object.entries(porPlano)) {
      r = linha(ws, r, [`Quotização extraordinária em atraso · ${p}`, eur(-v)], { eurCols: [2] });
      pintar(ws, r - 1, 1, 2, C.RED_LT, C.RED_DK, false);
    }
    r = linha(ws, r, ['Total em atraso', eur(-at.totais.totalAtraso_centimos)], { eurCols: [2], bold: true });
    total(ws, r - 1, 2, 1, C.RED_LT, C.RED_DK);
    if (at.totais.extraAVencer_centimos) {
      r = linha(ws, r, ['Quotização extraordinária ainda não vencida (informativo)', eur(at.totais.extraAVencer_centimos)], { eurCols: [2] });
    }
    r = nota(ws, r, 'Detalhe por fração na folha "Pagamentos em Atraso".', 3);
  }

  // Sumário
  r++;
  r = seccao(ws, r, 'Sumário', 3);
  r = linha(ws, r, ['Receitas do exercício', eur(ex.receitas.total_centimos)], { eurCols: [2] });
  r = linha(ws, r, ['Despesas do exercício', eur(-ex.despesas.total_centimos)], { eurCols: [2] });
  r = linha(ws, r, ['Total', eur(ex.resultado.exercicio_centimos)], { eurCols: [2], bold: true }); total(ws, r - 1, 2);
  r = linha(ws, r, ['Valores em dívida', eur(-at.totais.totalAtraso_centimos)], { eurCols: [2] });
  pintar(ws, r - 1, 1, 2, C.RED_LT, C.RED_DK);

  // Conta
  r++;
  r = seccao(ws, r, 'Conta Condomínio', 3);
  const b = d.banco;
  const sc = b?.saldoConhecido;
  if (sc) {
    if (sc.contaOrdem_centimos != null) r = linha(ws, r, [`Saldo conta à ordem (${sc.data})`, eur(sc.contaOrdem_centimos)], { eurCols: [2] });
    if (sc.contaPoupanca_centimos != null) r = linha(ws, r, [`Saldo conta poupança (${sc.data})`, eur(sc.contaPoupanca_centimos)], { eurCols: [2] });
    const totConta = (sc.contaOrdem_centimos != null && sc.contaPoupanca_centimos != null)
      ? sc.contaOrdem_centimos + sc.contaPoupanca_centimos : sc.total_centimos;
    r = linha(ws, r, [`Total nas contas do condomínio (${sc.data})`, eur(totConta)], { eurCols: [2], bold: true }); total(ws, r - 1, 2);
  } else {
    r = linha(ws, r, ['Saldo real não registado na app', null]);
  }
  if (b) r = linha(ws, r, ['Saldo calculado pela app', eur(b.saldoCalculado_centimos)], { eurCols: [2] });
  ws.views = [{ state: 'frozen', ySplit: 4 }];
  void rIni; void totRec;
}

// ───────────────────────── 2. PREVISTO vs REAL ─────────────────────────

function folhaPrevReal(wb, d) {
  const ws = wb.addWorksheet(`Orçamento ${d.ano} (Prev×Real)`);
  [40, 16, 16, 16, 9, 18].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const ex = d.exercicio;
  const orc = ex.orcamento;
  let r = cabecalho(ws, `Orçamento ${d.ano} · Previsto vs Real`, 6,
    orc ? `Orçamento ${orc.estado} · v${orc.versao}${orc.aprovadoEm ? ' · ' + new Date(orc.aprovadoEm).toLocaleDateString('pt-PT') : ''}` : `Sem orçamento registado para ${d.ano}`);

  r = seccao(ws, r, 'Receitas', 6);
  r = header(ws, r, ['Rubrica', 'Previsto', 'Real', 'Diferença', '%']);
  let z = false;
  for (const l of ex.receitas.linhas) {
    const pct = l.orcado_centimos ? Math.round(l.real_centimos / l.orcado_centimos * 100) + '%' : '—';
    r = linha(ws, r, [l.nome, l.orcado_centimos === null ? '—' : eur(l.orcado_centimos), eur(l.real_centimos),
      l.orcado_centimos === null ? '—' : eur(l.real_centimos - l.orcado_centimos), pct], { eurCols: [2, 3, 4], zebra: (z = !z) });
  }
  r = linha(ws, r, ['Total receitas', eur(ex.receitas.orcadoTotal_centimos), eur(ex.receitas.total_centimos),
    eur(ex.receitas.total_centimos - ex.receitas.orcadoTotal_centimos),
    ex.receitas.orcadoTotal_centimos ? Math.round(ex.receitas.total_centimos / ex.receitas.orcadoTotal_centimos * 100) + '%' : '—'], { eurCols: [2, 3, 4] });
  total(ws, r - 1, 5);
  if (ex.receitas.extraTemHistorico) {
    r = nota(ws, r, 'Quotas extraordinárias: inclui planos importados do ficheiro anterior; pagamentos anteriores a maio/2026 contabilizados por mês de referência.', 6);
  }
  if (orc?.outrasReceitas?.length) {
    r = nota(ws, r, 'Outras receitas previstas: ' + orc.outrasReceitas.map(o => `${o.descricao} (${txtEur(o.valor_centimos)})`).join(' · '), 6);
  }

  r++;
  r = seccao(ws, r, 'Despesas por rúbrica', 6);
  r = header(ws, r, ['Rúbrica', 'Previsto', 'Real', 'Desvio (Prev − Real)', '%', 'Estado']);
  const ESTADO = {
    ok: ['Dentro do orçamento', C.GREEN_LT, C.GREEN_DK], alerta: ['≥ 80% do previsto', C.AMBER_LT, C.AMBER_DK],
    ultrapassado: ['Ultrapassado', C.RED_LT, C.RED_DK], 'fora-orcamento': ['Fora do orçamento', C.RED_LT, C.RED_DK],
    'sem-movimento': ['Sem movimento', null, null], manual: ['Linha manual', null, null],
  };
  z = false;
  for (const l of ex.despesas.linhas) {
    const [lbl, bg, fg] = ESTADO[l.status] || [l.status];
    r = linha(ws, r, [l.nome, eur(l.orcado_centimos), eur(l.real_centimos), eur(l.desvio_centimos), l.pct === null ? '—' : l.pct + '%', lbl], { eurCols: [2, 3, 4], zebra: (z = !z) });
    if (bg) pintar(ws, r - 1, 6, 6, bg, fg);
  }
  r = linha(ws, r, ['Total despesas', eur(ex.despesas.orcadoTotal_centimos), eur(ex.despesas.total_centimos),
    eur(ex.despesas.orcadoTotal_centimos - ex.despesas.total_centimos),
    ex.despesas.orcadoTotal_centimos ? Math.round(ex.despesas.total_centimos / ex.despesas.orcadoTotal_centimos * 100) + '%' : '—', ''], { eurCols: [2, 3, 4] });
  total(ws, r - 1, 6);

  r++;
  r = seccao(ws, r, 'Resultado', 6);
  r = header(ws, r, ['', 'Previsto', 'Real']);
  const res = ex.resultado;
  r = linha(ws, r, ['Saldo bancário inicial (à ordem + poupança)', eur(res.saldoInicial_centimos), eur(res.saldoInicial_centimos)], { eurCols: [2, 3] });
  r = linha(ws, r, ['+ Receitas', eur(ex.receitas.orcadoTotal_centimos), eur(ex.receitas.total_centimos)], { eurCols: [2, 3] });
  r = linha(ws, r, ['− Despesas', eur(-ex.despesas.orcadoTotal_centimos), eur(-ex.despesas.total_centimos)], { eurCols: [2, 3] });
  r = linha(ws, r, ['= Saldo final', res.previsto_centimos === null ? '—' : eur(res.previsto_centimos), eur(res.real_centimos)], { eurCols: [2, 3] });
  total(ws, r - 1, 3);
  r++;
  nota(ws, r, 'Quotas ordinárias por mês de referência; quotas extraordinárias pelas prestações pagas com referência ao ano; despesas e outros recebimentos pela data do movimento. Estornos não contam (o movimento cancelado já sai da soma).', 6);
}

// ───────────────────────── 3. ORÇAMENTO ANO SEGUINTE ─────────────────────────

function folhaOrcamentoSeguinte(wb, d, nomes) {
  const o = d.orcamentoSeguinte;
  const ws = wb.addWorksheet(`Orçamento ${d.anoSeguinte}`, { properties: { tabColor: { argb: 'FF10B981' } } });
  [44, 14, 16, 16, 16, 16].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  let r = cabecalho(ws, `Orçamento ${d.anoSeguinte}`, 6,
    o ? `${o.estado === 'aprovado' ? 'Aprovado' : 'Proposta (rascunho)'} · v${o.versao}` : 'ORÇAMENTO EM FALTA');
  if (!o) {
    ws.mergeCells(r, 1, r, 6);
    ws.getCell(r, 1).value = `Ainda não foi criado o orçamento de ${d.anoSeguinte} na aplicação.`;
    pintar(ws, r, 1, 1, C.RED_LT, C.RED_DK);
    return;
  }
  const t = o.totais;
  r = seccao(ws, r, `Conta condomínio a 01 de janeiro ${o.ano}`, 6);
  r = linha(ws, r, ['Saldo conta à ordem esperado a 1 de janeiro', eur(t.saldoInicial)], { eurCols: [2] });
  r = linha(ws, r, ['Saldo conta poupança esperado a 1 de janeiro', eur(t.saldoPoupanca ?? t.fundoReserva ?? 0)], { eurCols: [2] });
  r = linha(ws, r, ['Saldo bancário esperado a 1 de janeiro', eur(t.saldoBancarioInicial ?? (t.saldoInicial + (t.fundoReserva || 0)))], { eurCols: [2], bold: true });

  r++;
  r = seccao(ws, r, `Receitas ${o.ano}`, 6);
  r = linha(ws, r, [`Quotização esperada ${o.ano}`, eur(t.valorAnualQuotas)], { eurCols: [2] });
  for (const x of o.outrasReceitas) r = linha(ws, r, [x.descricao, eur(x.valor_centimos)], { eurCols: [2] });
  r = linha(ws, r, [`Total receitas estimadas ${o.ano}`, eur(t.receitasTotal)], { eurCols: [2], bold: true }); total(ws, r - 1, 2);

  r++;
  r = seccao(ws, r, `Despesas ${o.ano}`, 6);
  r = header(ws, r, ['Rúbrica', `Previsto ${o.ano}`, `Real ${d.ano}`]);
  let i = 0;
  for (const x of o.despesas) {
    i++;
    r = linha(ws, r, [`${i}. ${x.nome}${x.manual ? ' (manual)' : ''}`, eur(x.valor_centimos),
      x.realizadoAnoAnt_centimos == null ? null : eur(x.realizadoAnoAnt_centimos)], { eurCols: [2, 3], zebra: i % 2 === 0 });
  }
  r = linha(ws, r, [`Total de despesas estimadas ${o.ano}`, eur(t.despesasTotal)], { eurCols: [2], bold: true }); total(ws, r - 1, 3);

  r++;
  r = linha(ws, r, [`Saldo final estimado ${o.ano}`, eur(t.resultadoEsperado)], { eurCols: [2], bold: true });
  total(ws, r - 1, 2, 1, t.resultadoEsperado < 0 ? C.RED_LT : C.GREEN_LT, t.resultadoEsperado < 0 ? C.RED_DK : C.GREEN_DK);

  r++;
  r = seccao(ws, r, `Proposta de quotas ${o.ano} · incremento ${o.incrementoPct}%`, 6);
  r = header(ws, r, ['Fração', 'Permilagem', `Mensal ${d.ano}`, `Mensal ${o.ano}`, `Anual ${o.ano}`, 'Variação mensal']);
  i = 0;
  for (const q of o.quotas) {
    r = linha(ws, r, [ident(q, nomes), q.permilage, eur(q.mensalAnt_centimos), eur(q.mensal_centimos), eur(q.anual_centimos),
      eur(q.mensal_centimos - q.mensalAnt_centimos)], { eurCols: [3, 4, 5, 6], zebra: (i++ % 2) === 1 });
  }
  const somaAnt = o.quotas.reduce((s, q) => s + q.mensalAnt_centimos, 0);
  r = linha(ws, r, ['Total', o.quotas.reduce((s, q) => s + q.permilage, 0), eur(somaAnt), eur(t.totalMensalQuotas), eur(t.valorAnualQuotas), eur(t.totalMensalQuotas - somaAnt)], { eurCols: [3, 4, 5, 6] });
  total(ws, r - 1, 6);
  if (o.observacoes) { r++; nota(ws, r, 'Observações: ' + o.observacoes, 6); }
}

// ───────────────────────── 4. PAGAMENTOS EM ATRASO ─────────────────────────

function folhaAtrasos(wb, d, nomes) {
  const ws = wb.addWorksheet('Pagamentos em Atraso', { properties: { tabColor: { argb: C.RED } } });
  [30, 18, 18, 20, 18, 18, 60].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  let r = cabecalho(ws, 'Pagamentos em atraso e em aberto', 7, `Situação à data de ${new Date(d.geradoEm).toLocaleDateString('pt-PT')}`);
  const a = d.atrasos;
  r = header(ws, r, ['Fração', 'Anos anteriores', `Quotas ${d.ano}`, 'Extraordinárias vencidas', 'TOTAL EM ATRASO', 'Extraord. a vencer', 'Detalhe']);
  if (!a.linhas.length) {
    linha(ws, r, ['Sem pagamentos em atraso', 0, 0, 0, 0, 0, ''], { eurCols: [2, 3, 4, 5, 6] });
    return;
  }
  for (const l of a.linhas) {
    const det = [];
    l.arrastadas.forEach(x => det.push(`${x.origem}${x.detalhe ? ` (${x.detalhe})` : ''}: ${txtEur(x.valor_centimos)}`));
    if (l.quotas_centimos) det.push(`Quotas ${d.ano} em atraso: ${l.mesesQuotas.join(', ')}`);
    l.extra.forEach(x => {
      if (x.atraso_centimos) det.push(`${x.plano} · vencido${x.mesesAtraso.length ? ` (${x.mesesAtraso.map(mesRefLbl).join(', ')})` : ''}: ${txtEur(x.atraso_centimos)}`);
      if (x.aVencer_centimos) det.push(`${x.plano} · a vencer: ${txtEur(x.aVencer_centimos)}`);
    });
    r = linha(ws, r, [ident(l, nomes), eur(l.arrastadas_centimos), eur(l.quotas_centimos), eur(l.extraAtraso_centimos),
      eur(l.totalAtraso_centimos), eur(l.extraAVencer_centimos), det.join('\n')], { eurCols: [2, 3, 4, 5, 6] });
    ws.getCell(r - 1, 7).alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(r - 1).height = Math.max(18, 15 * det.reduce((n, t) => n + Math.ceil(t.length / 62), 0));
    if (l.totalAtraso_centimos > 0) {
      pintar(ws, r - 1, 1, 5, C.RED_LT, C.RED_DK);
      ws.getCell(r - 1, 5).font = { bold: true, color: { argb: C.WHITE } };
      ws.getCell(r - 1, 5).fill = fill(C.RED);
    }
  }
  const t = a.totais;
  r = linha(ws, r, ['TOTAL', eur(t.arrastadas_centimos), eur(t.quotas_centimos), eur(t.extraAtraso_centimos), eur(t.totalAtraso_centimos), eur(t.extraAVencer_centimos), ''], { eurCols: [2, 3, 4, 5, 6] });
  total(ws, r - 1, 7, 1, C.RED_LT, C.RED_DK);
  r++;
  nota(ws, r, 'Quotas: em atraso após o dia 8 do mês de referência. Extraordinárias: prestação vencida quando a data prevista já passou. "A vencer" = prestações futuras ainda não vencidas (não é dívida).', 7);
  ws.views = [{ state: 'frozen', ySplit: 5, xSplit: 1 }];
}

// ───────────────────────── 5. QUOTAS ─────────────────────────

function folhaQuotas(wb, d, nomes) {
  const q = d.quotas;
  const ws = wb.addWorksheet(`Quotas ${d.ano}`);
  const nT = q.linhas.length;
  ws.getColumn(1).width = 30;
  for (let i = 2; i <= nT + 2; i++) ws.getColumn(i).width = nomes ? 16 : 11;
  let r = cabecalho(ws, `Quotas ${d.ano}`, nT + 2);

  // Bloco 1: frações em colunas (igual ao ficheiro de contas)
  r = header(ws, r, ['Frações', ...q.linhas.map(l => ident(l, nomes)), 'Totais']);
  if (nomes) ws.getRow(r - 1).height = 44;
  r = linha(ws, r, ['Valor mensal de quota', ...q.linhas.map(l => eur(l.quotaMensal_centimos)), eur(q.totais.quotaMensal_centimos)], { eurCols: range(2, nT + 2), bold: true });
  r = linha(ws, r, ['Previsão anual', ...q.linhas.map(l => eur(l.previstoAno_centimos)), eur(q.totais.previstoAno_centimos)], { eurCols: range(2, nT + 2) });

  r++;
  r = seccao(ws, r, `Receitas ${d.ano} (por mês de referência)`, nT + 2);
  for (let m = 0; m < 12; m++) {
    const vals = q.linhas.map(l => (l.meses[m].pago_centimos ? eur(l.meses[m].pago_centimos) : null));
    r = linha(ws, r, [MESES_LONG[m], ...vals, eur(q.totais.porMes[m])], { eurCols: range(2, nT + 2), zebra: m % 2 === 1 });
    q.linhas.forEach((l, i) => {
      const est = l.meses[m].estado;
      const cell = ws.getCell(r - 1, i + 2);
      if (est === 'atraso') { cell.value = cell.value ?? 'em atraso'; cell.fill = fill(C.RED_LT); cell.font = { bold: true, color: { argb: C.RED_DK }, size: 10 }; cell.alignment = { horizontal: 'right' }; }
      else if (est === 'pago') { cell.fill = fill(C.GREEN_LT); }
      else if (est === 'a_pagamento') { cell.fill = fill(C.BLUE_LT); }
    });
  }

  r++;
  const lastMes = (l) => (l.ultimoMesPago ? MESES_LONG[l.ultimoMesPago - 1] : '—');
  r = linha(ws, r, ['Última quota paga no mês…', ...q.linhas.map(lastMes), ''], {});
  r = linha(ws, r, [`Totais recebidos em ${d.ano}`, ...q.linhas.map(l => eur(l.pago_centimos)), eur(q.totais.pago_centimos)], { eurCols: range(2, nT + 2), bold: true });
  total(ws, r - 1, nT + 2);
  r = linha(ws, r, ['Previsão de quotas até à data', ...q.linhas.map(l => eur(l.esperadoAteHoje_centimos)), eur(q.totais.esperadoAteHoje_centimos)], { eurCols: range(2, nT + 2) });
  r = linha(ws, r, ['Situação', ...q.linhas.map(l => (l.emAtraso_centimos > 0 ? 'Quotas em atraso' : 'Quotas em dia')), ''], {});
  q.linhas.forEach((l, i) => {
    const c = ws.getCell(r - 1, i + 2);
    c.fill = fill(l.emAtraso_centimos > 0 ? C.RED_LT : C.GREEN_LT);
    c.font = { bold: true, size: 10, color: { argb: l.emAtraso_centimos > 0 ? C.RED_DK : C.GREEN_DK } };
  });
  r = linha(ws, r, ['Valor em atraso até à data', ...q.linhas.map(l => eur(l.emAtraso_centimos)), eur(q.totais.emAtraso_centimos)], { eurCols: range(2, nT + 2), bold: true });
  q.linhas.forEach((l, i) => { if (l.emAtraso_centimos > 0) pintar(ws, r - 1, i + 2, i + 2, C.RED_LT, C.RED_DK); });
  pintar(ws, r - 1, 1, 1, C.RED_LT, C.RED_DK);
  r = linha(ws, r, [`Valor em falta até DEZ ${d.ano}`, ...q.linhas.map(l => eur(l.emDividaAteDez_centimos)), eur(q.totais.emDividaAteDez_centimos)], { eurCols: range(2, nT + 2) });
  r++;
  nota(ws, r, 'Legenda: verde = pago · vermelho = em atraso (após dia 8) · azul = a pagamento (dia 1 a 8) · sem cor = a vencer. Dívidas de anos anteriores na folha "Pagamentos em Atraso".', nT + 2);
  ws.views = [{ state: 'frozen', ySplit: 5, xSplit: 1 }];
}

// ───────────────────────── 6. EXTRAORDINÁRIAS ─────────────────────────

function folhaExtraordinarias(wb, d, nomes) {
  const ws = wb.addWorksheet('Quotas Extraordinárias');
  [30, 16, 16, 16, 16, 30].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  let r = cabecalho(ws, 'Quotizações extraordinárias (planos de pagamento)', 6);
  const lista = d.extraordinarias.filter(p => p.totais.emFalta_centimos > 0 || p.estado === 'ativo'
    || String(p.dataFim || '').startsWith(d.ano) || String(p.dataInicio || '').startsWith(d.ano));
  if (!lista.length) { linha(ws, r, ['Sem quotizações extraordinárias em aberto ou com movimento no ano.']); return; }

  for (const p of lista) {
    r = seccao(ws, r, `${p.nome} · ${p.estado} · ${p.dataInicio || '?'} → ${p.dataFim || '?'} · valor total ${txtEur(p.valorTotal_centimos)}`, 6);
    r = header(ws, r, ['Fração', 'Quota total', 'Valor recebido', 'Em atraso', 'A vencer', 'Prestações vencidas']);
    let i = 0;
    for (const l of p.linhas) {
      r = linha(ws, r, [ident(l, nomes), eur(l.total_centimos), eur(l.pago_centimos), eur(l.atraso_centimos), eur(l.aVencer_centimos),
        l.mesesAtraso.map(mesRefLbl).join(', ')], { eurCols: [2, 3, 4, 5], zebra: (i++ % 2) === 1 });
      if (l.atraso_centimos > 0) pintar(ws, r - 1, 1, 6, C.RED_LT, C.RED_DK);
    }
    r = linha(ws, r, ['TOTAL', eur(p.totais.total_centimos), eur(p.totais.pago_centimos), eur(p.totais.atraso_centimos), eur(p.totais.aVencer_centimos), ''], { eurCols: [2, 3, 4, 5] });
    total(ws, r - 1, 6);
    r++;
  }
}

// ───────────────────────── 7. DESPESAS ─────────────────────────

function folhaDespesas(wb, d) {
  const dm = d.exercicio.despesasMensais;
  const ws = wb.addWorksheet(`Despesas ${d.ano}`);
  const nR = dm.linhas.length;
  ws.getColumn(1).width = 14;
  for (let i = 2; i <= nR + 2; i++) ws.getColumn(i).width = 15;
  let r = cabecalho(ws, `Despesas ${d.ano}`, Math.max(3, nR + 2));
  if (!nR) { linha(ws, r, ['Sem despesas registadas.']); return; }
  r = header(ws, r, ['Mês', ...dm.linhas.map(l => l.nome), 'TOTAL']);
  for (let m = 0; m < 12; m++) {
    r = linha(ws, r, [MESES_LONG[m], ...dm.linhas.map(l => (l.meses[m] ? eur(l.meses[m]) : null)), eur(dm.totaisMes[m])], { eurCols: range(2, nR + 2), zebra: m % 2 === 1 });
  }
  r = linha(ws, r, ['Total', ...dm.linhas.map(l => eur(l.total)), eur(dm.total)], { eurCols: range(2, nR + 2), bold: true });
  total(ws, r - 1, nR + 2);
  const medias = dm.linhas.map(l => { const n = l.meses.filter(v => v).length; return n ? eur(Math.round(l.total / n)) : null; });
  r = linha(ws, r, ['Custo médio', ...medias, eur(dm.mediaMensal)], { eurCols: range(2, nR + 2) });
  r++;
  nota(ws, r, 'Custo médio = total da rúbrica a dividir pelo nº de meses em que houve despesa nessa rúbrica.', Math.max(3, nR + 2));
  ws.views = [{ state: 'frozen', ySplit: 5, xSplit: 1 }];
}

// ───────────────────────── 8. PERMILAGENS ─────────────────────────

function folhaPermilagens(wb, d, nomes) {
  const ws = wb.addWorksheet('Permilagens');
  [30, 14].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  let r = cabecalho(ws, 'Permilagens', 2, ' ');
  r = header(ws, r, ['Fração', 'Permilagem']);
  let i = 0;
  for (const t of d.tenants) r = linha(ws, r, [ident(t, nomes), t.permilage], { zebra: (i++ % 2) === 1 });
  r = linha(ws, r, ['TOTAL', d.tenants.reduce((s, t) => s + (t.permilage || 0), 0)], { bold: true });
  total(ws, r - 1, 2);
}

function range(a, b) { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; }
