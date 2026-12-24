/**
 * Exporta para Excel uma simulação de repartição (simulador · v2.28.21).
 * A simulação não é gravada na app: o Excel é o registo.
 */
import { finalizarLivro } from './excel-estilo.js';
import { garantirExcelJS } from '../utils/vendor.js';

const eur = (c) => Math.round(c || 0) / 100;
const EUR_FMT = '#,##0.00 €;-#,##0.00 €';

/**
 * @param {{ descricao: string, modo: 'permilagem'|'igual', total_centimos: number,
 *           linhas: Array<{ letra: string, fracao: string, permilagem: number, valor_centimos: number }> }} sim
 * @returns {Promise<string>} nome do ficheiro
 */
export async function exportarSimulacao(sim) {
  await garantirExcelJS();
  if (!window.ExcelJS) throw new Error('Biblioteca ExcelJS não carregada.');
  if (!sim.total_centimos) throw new Error('Escreva o valor da despesa antes de exportar.');
  const wb = new window.ExcelJS.Workbook();
  const ws = wb.addWorksheet('Simulação');
  const hoje = new Date();
  const dataTxt = hoje.toLocaleDateString('pt-PT');
  const modoTxt = sim.modo === 'permilagem' ? 'Por permilagem' : `Partes iguais (${sim.linhas.length} frações)`;

  ws.mergeCells('A1:D1');
  ws.getCell('A1').value = `Simulação de repartição · ${sim.descricao || 'sem título'}`;
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF1E54C7' } };
  ws.getRow(1).height = 26;
  ws.mergeCells('A2:D2');
  ws.getCell('A2').value = `Condomínio Av. Amália Rodrigues, 24 · ${modoTxt} · ${dataTxt} · simulação, não registada nas contas`;
  ws.getCell('A2').font = { italic: true, size: 9, color: { argb: 'FF5B6B80' } };
  ws.getCell('A2').alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(2).height = 26;

  const h = 4;
  ['Letra', 'Fração', 'Permilagem (‰)', 'Valor a pagar'].forEach((t, i) => {
    const c = ws.getCell(h, i + 1);
    c.value = t;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E54C7' } };
    c.alignment = { horizontal: i >= 2 ? 'right' : 'left', vertical: 'middle' };
  });
  let r = h + 1;
  for (const l of sim.linhas) {
    ws.getCell(r, 1).value = l.letra || '';
    ws.getCell(r, 2).value = l.fracao;
    ws.getCell(r, 3).value = l.permilagem;
    ws.getCell(r, 4).value = eur(l.valor_centimos);
    ws.getCell(r, 4).numFmt = EUR_FMT;
    if ((r - h) % 2 === 0) for (let c = 1; c <= 4; c++) ws.getCell(r, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    r++;
  }
  const ult = r - 1;
  ws.getCell(r, 1).value = 'TOTAL';
  ws.getCell(r, 3).value = { formula: `SUM(C${h + 1}:C${ult})`, result: sim.linhas.reduce((s, l) => s + l.permilagem, 0) };
  ws.getCell(r, 4).value = { formula: `SUM(D${h + 1}:D${ult})`, result: eur(sim.total_centimos) };
  ws.getCell(r, 4).numFmt = EUR_FMT;
  for (let c = 1; c <= 4; c++) {
    const cell = ws.getCell(r, c);
    cell.font = { bold: true };
    cell.border = { top: { style: 'medium', color: { argb: 'FF1E54C7' } } };
  }
  r += 2;
  ws.mergeCells(`A${r}:D${r}`);
  ws.getCell(`A${r}`).value = 'Valores arredondados ao cêntimo; a diferença de arredondamento foi atribuída às frações com maior resto, para a soma dar o total exato.';
  ws.getCell(`A${r}`).font = { size: 9, color: { argb: 'FF5B6B80' } };
  ws.getCell(`A${r}`).alignment = { wrapText: true };
  ws.getRow(r).height = 28;

  ws.getColumn(1).width = 8;
  ws.getColumn(2).width = 22;
  ws.getColumn(3).width = 16;
  ws.getColumn(4).width = 16;
  ws.views = [{ state: 'frozen', ySplit: h }];

  finalizarLivro(wb, `Simulação · ${sim.descricao || ''}`.trim());
  const slug = (sim.descricao || 'simulacao').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'simulacao';
  const filename = `Simulacao_${slug}_${hoje.toISOString().slice(0, 10)}.xlsx`;
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
