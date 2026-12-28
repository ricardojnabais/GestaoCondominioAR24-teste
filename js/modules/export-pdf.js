/**
 * Geração de PDF de Recibo.
 *
 * Replica o layout do template usado na versão RecibosAR24 v3.0:
 *  - Caixa exterior com cabeçalho do condomínio (esq) + nº recibo (dir, vermelho)
 *  - Data formal por extenso
 *  - Linhas de "Recebi do(a) Sr.(ª)" + NIF + Fração
 *  - Importância por extenso + referente a
 *  - Valor numérico grande à esquerda
 *  - Carimbo azul rotacionado no canto inferior direito
 *
 * Regista no recibo `pdfGeradoEm` + `pdfGeradoPor` cada vez que se gera.
 */

import * as store from '../store/local-store.js';
import * as condominioInfo from './condominio-info.js';
import { valorPorExtenso, dataPorExtenso } from '../utils/extenso.js';
import { letraFracao, fracaoPorExtenso } from '../utils/format.js';
import { codigoVerificacao } from '../utils/verificacao.js';
import * as quotasLedger from './quotas-ledger.js';
import * as receiptsMod from './receipts.js';
import { garantirJsPDF } from '../utils/vendor.js';

const COR_ACENTO = [79, 70, 229];   // índigo V3.1
const COR_AZUL = [30, 84, 199];
const COR_PRETA = [20, 26, 46];

const TIPO_LABEL = {
  quota: 'Quota mensal',
  prestacao: 'Prestação de Plano',
  divida: 'Pagamento de valores em dívida',
  outro: 'Outro recebimento',
  recebimento: 'Recebimento',
  estorno: 'Estorno'
};

/**
 * Gera e descarrega o PDF de um recibo.
 * @param {string} reciboId
 * @param {string} operatorName - quem está a gerar
 * @returns {Promise<string>} - nome do ficheiro
 */
export async function gerarReciboPDF(reciboId, operatorName) {
  await garantirJsPDF();
  if (!window.jspdf) {
    throw new Error('jsPDF não disponível. Verifica que vendor/jspdf.umd.min.js foi carregado.');
  }
  const { jsPDF } = window.jspdf;

  const recibo = await store.getDoc('receipts', reciboId);
  if (!recibo) throw new Error('Recibo não encontrado.');

  const tenant = recibo.tenantId ? await store.getDoc('tenants', recibo.tenantId) : null;
  const cond = await condominioInfo.obter();

  // Construir descrição contextualizada
  let descricao = recibo.descricao || TIPO_LABEL[recibo.tipo] || 'Pagamento';
  if (recibo.tipo === 'quota' && recibo.mesReferencia?.length > 0) {
    descricao = mapearDescricaoQuota(recibo);
  } else if (recibo.tipo === 'prestacao' && recibo.planoId) {
    const plano = await store.getDoc('planos', recibo.planoId);
    descricao = `Prestação(ões) · ${plano?.nome || 'Plano'} · ${recibo.mesReferencia.join(', ')}`;
  }

  const extra = await prepararExtra(recibo, tenant).catch(e => { console.warn('[export-pdf] detalhe:', e); return {}; });

  extra.codigo = codigoVerificacao(recibo);   // v2.28.11
  extra.logo = await carregarLogo();           // v2.28.17 · símbolo AR24 no canto superior esquerdo

  const doc = new jsPDF('p', 'mm', 'a4');
  desenharRecibo(doc, recibo, tenant, cond, descricao, extra);

  // Registar emissão no recibo · APENAS quando o gerador é admin.
  // O condómino não tem Firebase Auth e a regra Firestore de `receipts`
  // exige request.auth != null para write, pelo que tentar gravar daria
  // "missing or insufficient permissions" e bloqueava o download.
  try {
    const { getSession } = await import('../auth/local-auth.js');
    const role = getSession()?.role;
    if (role === 'admin') {
      recibo.pdfGeradoEm = Date.now();
      recibo.pdfGeradoPor = operatorName || null;
      recibo.pdfGeracoes = (recibo.pdfGeracoes || 0) + 1;
      await store.setDoc('receipts', recibo);
    }
  } catch (e) {
    // Nunca bloquear a geração do PDF por causa do log de emissão.
    console.warn('[export-pdf] Registo de emissão falhou (continua sem registar):', e.message);
  }

  // Nome do ficheiro
  const reciboNum = (recibo.recibo_numero || 'sn').replace(/[/\\?%*:|"<>]/g, '_').replace(/ /g, '_');
  const fracaoSlug = (tenant?.fraction || '').replace(/[^a-zA-Z0-9]/g, '');
  const filename = `RCB_${reciboNum}_${fracaoSlug}.pdf`;

  doc.save(filename);
  return filename;
}

const MESES_MIN = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const nomeMes = (mref) => { const [y, m] = String(mref).split('-'); return `${MESES_MIN[parseInt(m, 10) - 1]} de ${y}`; };

/** Linhas do detalhe e notas (situação após o recibo) · v2.28.8 */
async function prepararExtra(recibo, tenant) {
  const linhas = [], notas = [];
  const meses = [...(recibo.mesReferencia || [])].sort();
  const excesso = recibo.excesso_centimos || 0;
  // v2.28.31 · outras dívidas pagas no mesmo recibo (amortizações, acordo)
  const linhasComp = (recibo.componentes || []).filter(c => (c.aplicado_centimos ?? c.valor_centimos) > 0)
    .map(c => ({ texto: c.descricao || 'Amortização de valor em dívida', valor_centimos: c.aplicado_centimos ?? c.valor_centimos }));
  if (recibo.tipo === 'quota' && meses.length) {
    const base = (recibo.valor_centimos || 0) - excesso - (recibo.componentesTotal_centimos || 0);
    let aloc = recibo.quotaAlloc;
    if (!aloc) {
      const por = Math.floor(base / meses.length); let resto = base - por * meses.length;
      aloc = Object.fromEntries(meses.map(m => { const v = por + (resto > 0 ? 1 : 0); if (resto > 0) resto--; return [m, v]; }));
    }
    for (const m of meses) {
      const v = aloc[m] || 0; if (!v) continue;
      const q = quotasLedger.quotaDoMes(tenant, m);
      let texto = `Quota de ${nomeMes(m)}`;
      if (q && v < q - 100) {
        const pagoTotal = await receiptsMod.valorPagoNoMes(recibo.tenantId, m).catch(() => 0);
        texto = pagoTotal >= q - 100 ? `Acerto da quota de ${nomeMes(m)}` : `Quota de ${nomeMes(m)} (parcial)`;
      }
      linhas.push({ texto, valor_centimos: v });
    }
    linhas.push(...linhasComp);
    if (excesso > 0) linhas.push({ texto: 'Fica a crédito (saldo a favor)', valor_centimos: excesso });
    // situação: quotas do ano pagas (x/12) · v2.28.10
    const ano = meses[meses.length - 1].slice(0, 4);
    let pagas = 0, comQuota = 0;
    for (let m = 1; m <= 12; m++) {
      const mref = `${ano}-${String(m).padStart(2, '0')}`;
      const q = quotasLedger.quotaDoMes(tenant, mref);
      if (!q) continue;
      comQuota++;
      const pago = await receiptsMod.valorPagoNoMes(recibo.tenantId, mref).catch(() => 0);
      if (pago >= q - 100) pagas++;
    }
    if (comQuota) notas.push({ rotulo: 'Situação após este recibo', valor: `Quotas de ${ano} pagas: ${pagas}/${comQuota}` });
  } else if (recibo.tipo === 'prestacao' && meses.length) {
    const por = Math.floor((recibo.valor_centimos || 0) / meses.length); let resto = (recibo.valor_centimos || 0) - por * meses.length;
    for (const m of meses) { const v = por + (resto > 0 ? 1 : 0); if (resto > 0) resto--; linhas.push({ texto: `Prestação de ${nomeMes(m)}`, valor_centimos: v }); }
    // situação: prestações pagas (x/y) deste plano para esta fração · v2.28.10
    try {
      const prest = (await store.queryDocs('prestacoes', { planoId: recibo.planoId }))
        .filter(p => p.tenantId === recibo.tenantId && p.estado !== 'cancelada');
      if (prest.length) notas.push({ rotulo: 'Situação após este recibo', valor: `Prestações pagas: ${prest.filter(p => p.estado === 'paga').length}/${prest.length}` });
    } catch (e) { /* sem acesso às prestações */ }
  } else if (recibo.tipo === 'divida' && linhasComp.length) {
    linhas.push(...linhasComp);
    if (excesso > 0) linhas.push({ texto: 'Fica a crédito (saldo a favor)', valor_centimos: excesso });
  } else {
    linhas.push({ texto: recibo.descricao || 'Recebimento', valor_centimos: recibo.valor_centimos || 0 });
  }
  if (linhasComp.length && recibo.tipo === 'quota') {
    notas.push({ rotulo: 'Composição do pagamento', valor: `Total ${formatValor(recibo.valor_centimos)} €: quotas ${formatValor(Math.max(0, (recibo.valor_centimos || 0) - excesso - (recibo.componentesTotal_centimos || 0)))} € + outras dívidas ${formatValor(recibo.componentesTotal_centimos || 0)} €` });
  }
  if (recibo.saldoUsado_centimos > 0) notas.push({ rotulo: 'Pago com saldo a favor', valor: `${formatValor(recibo.saldoUsado_centimos)} €` });
  // tipo de pagamento escolhido no registo (a data já está no cabeçalho) · v2.28.10
  let tipoTxt = { quota: 'Pagamento de quota', prestacao: 'Pagamento de prestação', divida: 'Pagamento de valores em dívida', outro: 'Outro recebimento', recebimento: 'Recebimento' }[recibo.tipo] || 'Pagamento';
  if (recibo.tipo === 'quota' && linhasComp.length) tipoTxt = 'Pagamento de quota e de valores em dívida';
  if (recibo.tipo === 'prestacao' && recibo.planoId) {
    const plano = await store.getDoc('planos', recibo.planoId).catch(() => null);
    if (plano?.nome) tipoTxt += ` · ${plano.nome}`;
  }
  notas.unshift({ rotulo: 'Tipo de pagamento', valor: tipoTxt });
  return { linhas, notas };
}

function mapearDescricaoQuota(recibo) {
  const meses = (recibo.mesReferencia || []).slice().sort();
  const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  if (meses.length === 1) {
    const [y, m] = meses[0].split('-');
    return `Quota mensal de ${MESES[parseInt(m, 10) - 1]} de ${y}`;
  }
  // Múltiplos meses
  const [y1, m1] = meses[0].split('-');
  const [y2, m2] = meses[meses.length - 1].split('-');
  if (y1 === y2) {
    return `Quotas de ${MESES[parseInt(m1, 10) - 1]} a ${MESES[parseInt(m2, 10) - 1]} de ${y1}`;
  }
  return `Quotas de ${MESES[parseInt(m1, 10) - 1]} ${y1} a ${MESES[parseInt(m2, 10) - 1]} ${y2}`;
}

/** Símbolo AR24 (anel + monograma, azul da app) como dataURL, para o jsPDF. Em cache. */
let _logoCache;
async function carregarLogo() {
  if (_logoCache !== undefined) return _logoCache;
  try {
    const r = await fetch('assets/logo-mark-azul.png');
    if (!r.ok) throw new Error(r.status);
    const blob = await r.blob();
    _logoCache = await new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = ko; fr.readAsDataURL(blob); });
  } catch (e) { console.warn('[export-pdf] logótipo indisponível:', e); _logoCache = null; }
  return _logoCache;
}

/** Desenha 1 recibo na página A4 · v2.28.8 (proposta A: estilo V3.1 + detalhe + carimbo). */
function desenharRecibo(doc, recibo, tenant, cond, descricao, extra = {}) {
  const PAGE_W = 210, M = 16, W = PAGE_W - 2 * M;
  const INK = [15, 23, 42], MUTED = [91, 107, 128], LINE = [226, 232, 240], AC = COR_ACENTO;
  const setT = (c) => doc.setTextColor(...c);
  const lbl = (t, x, y, opts) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); setT(MUTED); doc.text(t.toUpperCase(), x, y, opts); };
  const campo = (rotulo, valor, x, y, w, { bold = false, size = 10 } = {}) => {
    lbl(rotulo, x, y);
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); setT(INK);
    const linhas = doc.splitTextToSize(String(valor || '—'), w);
    doc.text(linhas.slice(0, 2), x, y + 5);
    const yLinha = y + 6.5 + (Math.min(linhas.length, 2) - 1) * 4.2;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(x, yLinha, x + w, yLinha);
    return yLinha;
  };

  // ── Cartão do recibo ──
  const Y0 = 14;
  let y = Y0 + 8;
  // símbolo AR24 (v2.28.17, no lugar do antigo quadrado azul com "24")
  let xT = M + 6;
  if (extra.logo) {
    try { doc.addImage(extra.logo, 'PNG', M + 5, y - 3.2, 14, 14); xT = M + 22; } catch (e) { console.warn('[export-pdf] addImage:', e); }
  }
  // condomínio
  doc.setFont('helvetica', 'bold'); setT(INK); doc.setFontSize(10.5); doc.text(cond.nome || '', xT, y + 1.5);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); setT(MUTED);
  doc.text(`${cond.morada || ''} · ${cond.codigoPostal || ''} ${capitalize(cond.localidade)}`, xT, y + 5.6);
  doc.text(`NIF ${formatarNif(cond.nif)}${cond.email ? ' · ' + cond.email : ''}`, xT, y + 9.4);
  // número + data
  const xR = M + W - 6;
  lbl('Recibo', xR, y - 0.5, { align: 'right' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15); setT(AC);
  doc.text(recibo.recibo_numero || '', xR, y + 6, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); setT([71, 85, 105]);
  doc.text(formatarDataLinha(recibo.data, cond.localidade), xR, y + 10.5, { align: 'right' });

  // campos
  const xL = M + 6, wIn = W - 12;
  y += 20;
  const fr = tenant?.fraction || recibo.fraction || '';
  const letra = letraFracao(fr, tenant?.letra);
  const fracaoTxt = letra ? `${letra} · ${fracaoPorExtenso(fr)}` : fracaoPorExtenso(fr);
  campo('Recebi de', recibo.tenantName || tenant?.name || '', xL, y, wIn * 0.5, { bold: true });
  campo('NIF', formatarNif(tenant?.nif || recibo.pagadorNif || ''), xL + wIn * 0.54, y, wIn * 0.18);
  campo('Fração', fracaoTxt, xL + wIn * 0.76, y, wIn * 0.24);
  y += 14;
  const yImp = campo('A importância de', valorPorExtenso(recibo.valor_centimos || 0), xL, y, wIn * 0.66);
  lbl('Valor', xR, y, { align: 'right' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20); setT(INK);
  doc.text(`${formatValor(recibo.valor_centimos || 0)} €`, xR, y + 8, { align: 'right' });
  y = Math.max(yImp, y + 9) + 7;
  // v03.01 · forma de pagamento (recibos novos); recibos antigos mantêm o aspeto
  const FORMAS = { transferencia: 'Transferência bancária', mbway: 'MB Way', numerario: 'Numerário', cheque: 'Cheque' };
  const forma = FORMAS[recibo.formaPagamento];
  let yRef;
  if (forma) {
    campo('Referente a', descricao, xL, y, wIn * 0.64);
    yRef = campo('Forma de pagamento', forma + (recibo.referenciaPagamento ? ` · ${recibo.referenciaPagamento}` : ''), xL + wIn * 0.68, y, wIn * 0.32);
    yRef = Math.max(yRef, y + 6.5);
  } else {
    yRef = campo('Referente a', descricao, xL, y, wIn);
  }
  const Y1 = yRef + 7;
  doc.setDrawColor(...LINE); doc.setLineWidth(0.35);
  doc.roundedRect(M, Y0, W, Y1 - Y0, 4, 4, 'S');

  // ── Detalhe ──
  y = Y1 + 9;
  const linhas = extra.linhas || [];
  if (linhas.length) {
    lbl('Detalhe', M, y);
    y += 3;
    const rowH = 6.4, xVal = M + W - 3;
    doc.setFillColor(248, 250, 252); doc.rect(M, y, W, rowH, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); setT(MUTED);
    doc.text('Descrição', M + 3, y + 4.3); doc.text('Valor', xVal, y + 4.3, { align: 'right' });
    y += rowH;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); setT(INK);
    for (const l of linhas) {
      doc.setDrawColor(241, 245, 249); doc.line(M, y, M + W, y);
      doc.text(doc.splitTextToSize(l.texto, W - 40)[0], M + 3, y + 4.4);
      doc.text(`${formatValor(l.valor_centimos)} €`, xVal, y + 4.4, { align: 'right' });
      y += rowH;
    }
    doc.setDrawColor(203, 213, 225); doc.setLineWidth(0.5); doc.line(M, y, M + W, y);
    doc.setFont('helvetica', 'bold');
    doc.text('Total', M + 3, y + 4.6); doc.text(`${formatValor(recibo.valor_centimos || 0)} €`, xVal, y + 4.6, { align: 'right' });
    y += rowH + 1;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.3);
    doc.roundedRect(M, Y1 + 12, W, y - (Y1 + 12), 2.5, 2.5, 'S');
  }

  // ── Situação / notas ──
  y += 8;
  const notas = extra.notas || [];
  if (notas.length) {
    const wN = (W - 8 * (notas.length - 1)) / notas.length;
    notas.forEach((n, i) => campo(n.rotulo, n.valor, M + i * (wN + 8), y, wN));
    y += 16;
  }

  // ── Assinatura + carimbo ──
  const ySig = Math.max(y + 20, 150);
  const xSig = M + W - 70;
  doc.setDrawColor(...INK); doc.setLineWidth(0.3); doc.line(xSig, ySig, M + W, ySig);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); setT(INK);
  doc.text('A Administração', xSig, ySig + 4.5);
  desenharCarimbo(doc, cond, xSig + 36, ySig - 12.5);
  // código de verificação (à esquerda, à altura da assinatura) · v2.28.11
  if (extra.codigo) {
    lbl('Código de verificação', M, ySig - 1);
    doc.setFont('courier', 'bold'); doc.setFontSize(11); setT(INK);
    doc.text(extra.codigo, M, ySig + 4.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); setT(MUTED);
    doc.text('Confirme na app do condomínio, em Recibos.', M, ySig + 8.5);
  }

  // ── Rodapé ──
  doc.setDrawColor(...LINE); doc.setLineWidth(0.3); doc.line(M, 281, M + W, 281);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7); setT(MUTED);
  doc.text('Documento emitido pela Gestão do Condomínio AR24', M, 285.5);
  doc.text(`Gerado em ${new Date().toLocaleString('pt-PT')}`, M + W, 285.5, { align: 'right' });
}

function formatarDataLinha(iso, localidade) {
  if (!iso) return '';
  return `${capitalize(localidade || 'Amadora')}, ${dataPorExtenso(iso).replace(/ de ([A-ZÇ])/, (m, c) => ' de ' + c.toLowerCase())}`;
}

function capitalize(s) {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function formatValor(centimos) {
  const v = (centimos / 100).toFixed(2).replace('.', ',');
  // Adicionar separador de milhares
  const [int, dec] = v.split(',');
  const intWithSep = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${intWithSep},${dec}`;
}

/**
 * Desenha o carimbo "Condomínio + morada + NIF" rotacionado.
 * Replica visualmente o carimbo do template v3.0.
 */
function desenharCarimbo(doc, cond, centerX, centerY) {
  const ANGLE_DEG = -6;
  const w = 52, h = 18;

  doc.setDrawColor(...COR_AZUL);
  doc.setTextColor(...COR_AZUL);
  doc.setLineWidth(0.5);

  // 2 retângulos concêntricos rotacionados (borda dupla azul)
  retanguloRotacionado(doc, centerX, centerY, w, h, ANGLE_DEG);
  retanguloRotacionado(doc, centerX, centerY, w - 1.8, h - 1.8, ANGLE_DEG);

  // 4 linhas de texto, centradas, rotacionadas
  const linhas = [
    { texto: 'CONDOMÍNIO',                                              bold: true,  size: 7.5 },
    { texto: cond.morada,                                                bold: false, size: 7   },
    { texto: `${cond.codigoPostal} ${capitalize(cond.localidade)}`,      bold: false, size: 7   },
    { texto: `NIF: ${formatarNif(cond.nif)}`,                            bold: true,  size: 7   }
  ];

  // v2.28.8 · texto alinhado com a moldura: cada linha começa no ponto certo ao longo
  // do eixo rodado (o align:'center' do jsPDF não acompanha a rotação).
  const a = -ANGLE_DEG * Math.PI / 180;            // rotação visual (anti-horária)
  const ux = Math.cos(a), uy = -Math.sin(a);       // direção do texto
  const vx = Math.sin(a), vy = Math.cos(a);        // perpendicular (para baixo)
  const lineHeight = 2.9;
  const startOffset = -((linhas.length - 1) * lineHeight) / 2;
  linhas.forEach((linha, i) => {
    doc.setFont('helvetica', linha.bold ? 'bold' : 'normal');
    doc.setFontSize(linha.size);
    const tw = doc.getTextWidth(linha.texto);
    const off = startOffset + i * lineHeight + linha.size * 0.3528 * 0.35;   // centrar na vertical
    const x = centerX + off * vx - (tw / 2) * ux;
    const y = centerY + off * vy - (tw / 2) * uy;
    doc.text(linha.texto, x, y, { angle: -ANGLE_DEG });
  });

  // Resetar cor para o resto do documento
  doc.setTextColor(...COR_PRETA);
  doc.setDrawColor(...COR_PRETA);
}

/** Desenha retângulo com rotação em torno do centro. */
function retanguloRotacionado(doc, cx, cy, w, h, angleDeg) {
  const rad = angleDeg * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  const corners = [
    [-w / 2, -h / 2],
    [+w / 2, -h / 2],
    [+w / 2, +h / 2],
    [-w / 2, +h / 2]
  ].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);

  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    doc.line(a[0], a[1], b[0], b[1]);
  }
}

function formatarNif(nif) {
  if (!nif) return '';
  const s = String(nif).replace(/\s/g, '');
  if (s.length !== 9) return s;
  return `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6, 9)}`;
}
