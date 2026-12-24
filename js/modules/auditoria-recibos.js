/**
 * Auditoria de Recibos · exportação anual em Excel
 *
 * exportarAuditoria(ano) · gera Excel no formato de auditoria externa
 * (4 sheets: Recibos, Resumo Mensal, Por Condómino, Condóminos). Anos >= 2026.
 *
 * Nota: os 64 recibos canónicos de 2026 (importados no arranque) têm
 * excluirDoSaldo=true e excluirDeContagem=true · são registo histórico e não
 * contam para quotas, análise, saldo nem orçamento.
 */

import * as store from '../store/local-store.js';
import { compararFracao } from '../utils/format.js';
import { finalizarLivro } from './excel-estilo.js';
import { codigoVerificacao } from '../utils/verificacao.js';
import { valorPorExtenso } from '../utils/extenso.js';
import { garantirExcelJS } from '../utils/vendor.js';

const ANO_AUDITORIA = 2026;

// ────────────────────────────────────────────────────────────
// EXPORTAÇÃO AUDITORIA · formato igual ao Excel externo
// ────────────────────────────────────────────────────────────

const C = {
  PRIMARY: '1A2740',      // azul-escuro
  PRIMARY_LT: 'D4AF37',   // dourado (totais)
  PRIMARY_DK: 'FFFFFF',
  HEADER_BG: '1A2740',
  HEADER_FG: 'FFFFFF',
  ZEBRA: 'F6F1DE',
  IVORY: 'FAF8F2'
};

const MESES_PT = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
                  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

function centavosToEur(c) { return Math.round(c || 0) / 100; }

function styleHeader(sheet, rowIdx, ncols) {
  for (let i = 1; i <= ncols; i++) {
    const cell = sheet.getCell(rowIdx, i);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.HEADER_BG } };
    cell.font = { color: { argb: C.HEADER_FG }, bold: true, size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = { bottom: { style: 'thin', color: { argb: C.PRIMARY_LT } } };
  }
  sheet.getRow(rowIdx).height = 22;
}

function styleZebra(sheet, firstRow, lastRow, ncols) {
  for (let r = firstRow; r <= lastRow; r++) {
    const isZebra = (r - firstRow) % 2 === 1;
    for (let c = 1; c <= ncols; c++) {
      const cell = sheet.getCell(r, c);
      if (isZebra) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.ZEBRA } };
      }
      cell.alignment = cell.alignment || { vertical: 'middle' };
    }
  }
}

function styleTotal(sheet, rowIdx, ncols) {
  for (let c = 1; c <= ncols; c++) {
    const cell = sheet.getCell(rowIdx, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.PRIMARY_LT } };
    cell.font = { bold: true, color: { argb: C.PRIMARY } };
  }
}

async function downloadWorkbook(wb, filename) {
  finalizarLivro(wb, 'Auditoria de recibos');   // v2.28.5
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exporta Excel de auditoria para o ano indicado.
 * Formato idêntico ao ficheiro de auditoria externo:
 *  Sheet 1 · Recibos (8 colunas: Nº, Data, Condómino, Fração, NIF, Descrição, Valor, Extenso)
 *  Sheet 2 · Resumo Mensal (4 colunas)
 *  Sheet 3 · Por Condómino (5 colunas)
 *  Sheet 4 · Condóminos (5 colunas)
 *
 * Apenas anos >= 2026 são auditáveis. Anos anteriores são históricos importados.
 *
 * @param {number} ano - ano a exportar (default: 2026)
 */
export async function exportarAuditoria(ano = ANO_AUDITORIA) {
  await garantirExcelJS();
  if (typeof ExcelJS === 'undefined') {
    throw new Error('ExcelJS não carregado. Recarrega a página.');
  }
  if (typeof ano !== 'number' || ano < ANO_AUDITORIA) {
    throw new Error(`Exportação de auditoria só está disponível a partir de ${ANO_AUDITORIA}.`);
  }

  // Carregar dados
  const todos = await store.listDocs('receipts');
  const recibos = todos
    .filter(r => String(r.ano) === String(ano))   // v2.28.4 · recibos novos guardam o ano como texto
    .sort((a, b) => {
      // Ordenar por número de recibo (extrair os 3 dígitos)
      const na = parseInt(String(a.recibo_numero || '').replace(/[^0-9]/g, '').slice(0, 3), 10) || 0;
      const nb = parseInt(String(b.recibo_numero || '').replace(/[^0-9]/g, '').slice(0, 3), 10) || 0;
      return na - nb;
    });

  if (recibos.length === 0) throw new Error(`Não há recibos de ${ano} para exportar.`);

  const tenants = await store.listDocs('tenants');
  const tenantById = {};
  for (const t of tenants) tenantById[t.id] = t;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Gestão do Condomínio AR24';
  wb.created = new Date();

  // ──────── SHEET 1 · RECIBOS ────────
  const wsRec = wb.addWorksheet('Recibos');
  wsRec.mergeCells('A1:H1');
  wsRec.getCell('A1').value = 'Condomínio Av. Amália Rodrigues, 24';
  wsRec.getCell('A1').font = { bold: true, size: 14, color: { argb: C.PRIMARY } };
  wsRec.mergeCells('A2:H2');
  wsRec.getCell('A2').value = `Histórico de Recibos Emitidos · Ano ${ano} (Auditoria)`;
  wsRec.getCell('A2').font = { italic: true, color: { argb: C.PRIMARY } };
  wsRec.mergeCells('A3:H3');
  const hoje = new Date();
  wsRec.getCell('A3').value = `Exportado em: ${hoje.toLocaleDateString('pt-PT')}`;
  wsRec.getCell('A3').font = { italic: true, size: 9, color: { argb: '707070' } };

  const recHeaders = ['Nº Recibo', 'Data', 'Condómino', 'Fração', 'NIF', 'Descrição', 'Valor (€)', 'Por Extenso', 'Código de verificação'];
  wsRec.addRow([]); // linha 4 em branco
  wsRec.addRow(recHeaders); // linha 5
  styleHeader(wsRec, 5, 9);

  for (const r of recibos) {
    const tenant = tenantById[r.tenantId] || {};
    wsRec.addRow([
      r.recibo_numero || '',
      r.data ? new Date(r.data + 'T12:00:00') : '',
      r.tenantName || tenant.name || '',
      r.fraction || tenant.fraction || '',
      r.nif || tenant.nif || '',
      r.descricao || '',
      centavosToEur(r.valor_centimos),
      r.extenso || (r.valor_centimos ? valorPorExtenso(Math.abs(r.valor_centimos)) : ''),
      codigoVerificacao(r)
    ]);
  }

  // Formatos
  wsRec.getColumn(2).numFmt = 'dd/mm/yyyy';
  wsRec.getColumn(7).numFmt = '#,##0.00 €';
  wsRec.columns = [
    { width: 18 }, { width: 12 }, { width: 28 }, { width: 14 },
    { width: 14 }, { width: 50 }, { width: 12 }, { width: 60 }, { width: 22 }
  ];
  const lastRow = 5 + recibos.length;
  styleZebra(wsRec, 6, lastRow, 9);

  // Total
  wsRec.addRow([]);
  const totalRow = wsRec.addRow(['', '', '', '', '', 'TOTAL', { formula: `SUM(G6:G${lastRow})`, result: recibos.reduce((s, r) => s + centavosToEur(r.valor_centimos), 0) }, '']);
  styleTotal(wsRec, totalRow.number, 9);
  totalRow.getCell(7).numFmt = '#,##0.00 €';

  wsRec.views = [{ state: 'frozen', xSplit: 0, ySplit: 5 }];

  // ──────── SHEET 2 · RESUMO MENSAL ────────
  const wsRm = wb.addWorksheet('Resumo Mensal');
  wsRm.mergeCells('A1:D1');
  wsRm.getCell('A1').value = `Resumo Mensal · Ano ${ano}`;
  wsRm.getCell('A1').font = { bold: true, size: 14, color: { argb: C.PRIMARY } };
  wsRm.addRow([]);
  wsRm.addRow(['Mês', 'Nº Recibos', 'Total Recebido (€)', 'Média por Recibo (€)']);
  styleHeader(wsRm, 3, 4);

  const porMes = {};
  for (const r of recibos) {
    const m = (r.data || '').slice(0, 7);
    if (!porMes[m]) porMes[m] = { count: 0, sum: 0 };
    porMes[m].count++;
    porMes[m].sum += centavosToEur(r.valor_centimos);
  }
  const mesesOrdenados = Object.keys(porMes).sort();
  for (const m of mesesOrdenados) {
    const [ano, mes] = m.split('-');
    const label = `${MESES_PT[parseInt(mes, 10) - 1]} ${ano}`;
    const d = porMes[m];
    wsRm.addRow([label, d.count, d.sum, d.sum / d.count]);
  }
  wsRm.addRow([]);
  const totalMes = wsRm.addRow([
    'TOTAL',
    recibos.length,
    recibos.reduce((s, r) => s + centavosToEur(r.valor_centimos), 0),
    recibos.length > 0 ? recibos.reduce((s, r) => s + centavosToEur(r.valor_centimos), 0) / recibos.length : 0
  ]);
  styleTotal(wsRm, totalMes.number, 4);
  wsRm.getColumn(3).numFmt = '#,##0.00 €';
  wsRm.getColumn(4).numFmt = '#,##0.00 €';
  wsRm.columns = [{ width: 20 }, { width: 12 }, { width: 20 }, { width: 22 }];
  styleZebra(wsRm, 4, 3 + mesesOrdenados.length, 4);
  wsRm.views = [{ state: 'frozen', xSplit: 0, ySplit: 3 }];

  // ──────── SHEET 3 · POR CONDÓMINO ────────
  const wsPc = wb.addWorksheet('Por Condómino');
  wsPc.mergeCells('A1:E1');
  wsPc.getCell('A1').value = `Resumo por Condómino · Ano ${ano}`;
  wsPc.getCell('A1').font = { bold: true, size: 14, color: { argb: C.PRIMARY } };
  wsPc.addRow([]);
  wsPc.addRow(['Condómino', 'Fração', 'NIF', 'Nº Recibos', 'Total Pago (€)']);
  styleHeader(wsPc, 3, 5);

  const porCond = {};
  for (const r of recibos) {
    const k = r.tenantId;
    const t = tenantById[k] || {};
    if (!porCond[k]) {
      porCond[k] = {
        nome: r.tenantName || t.name || '',
        fraction: r.fraction || t.fraction || '',
        nif: r.nif || t.nif || '',
        count: 0, sum: 0
      };
    }
    porCond[k].count++;
    porCond[k].sum += centavosToEur(r.valor_centimos);
  }
  const condsOrdenados = Object.values(porCond).sort((a, b) => b.sum - a.sum);
  for (const c of condsOrdenados) {
    wsPc.addRow([c.nome, c.fraction, c.nif, c.count, c.sum]);
  }
  const totalPc = wsPc.addRow([
    'TOTAL', '', '',
    condsOrdenados.reduce((s, c) => s + c.count, 0),
    condsOrdenados.reduce((s, c) => s + c.sum, 0)
  ]);
  styleTotal(wsPc, totalPc.number, 5);
  wsPc.getColumn(5).numFmt = '#,##0.00 €';
  wsPc.columns = [{ width: 30 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 18 }];
  styleZebra(wsPc, 4, 3 + condsOrdenados.length, 5);
  wsPc.views = [{ state: 'frozen', xSplit: 0, ySplit: 3 }];

  // ──────── SHEET 4 · CONDÓMINOS ────────
  const wsCo = wb.addWorksheet('Condóminos');
  wsCo.mergeCells('A1:E1');
  wsCo.getCell('A1').value = 'Lista de Condóminos';
  wsCo.getCell('A1').font = { bold: true, size: 14, color: { argb: C.PRIMARY } };
  wsCo.addRow([]);
  wsCo.addRow(['Nome', 'Fração', 'NIF', 'Email', 'Quota Mensal (€)']);
  styleHeader(wsCo, 3, 5);

  const tenantsOrdenados = [...tenants].sort((a, b) => compararFracao(a.fraction, b.fraction));
  for (const t of tenantsOrdenados) {
    const quota = (t.rentByYear || {})[ano];
    wsCo.addRow([
      t.name || '',
      t.fraction || '',
      t.nif || '',
      t.email || '(sem email)',
      quota != null ? centavosToEur(quota) : ''
    ]);
  }
  wsCo.getColumn(5).numFmt = '#,##0.00 €';
  wsCo.columns = [{ width: 30 }, { width: 14 }, { width: 14 }, { width: 36 }, { width: 18 }];
  styleZebra(wsCo, 4, 3 + tenantsOrdenados.length, 5);
  wsCo.views = [{ state: 'frozen', xSplit: 0, ySplit: 3 }];

  // Download
  const filename = `Auditoria_Recibos_AR24_${ano}.xlsx`;
  await downloadWorkbook(wb, filename);
  return filename;
}
