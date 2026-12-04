/**
 * Estilo comum dos ficheiros Excel · v2.28.5
 *
 * Todos os Excel exportados pela app passam por `finalizarLivro(wb, nome)` antes de
 * serem gravados. Assim ficam iguais entre si e com a paleta da V3.1, sem mexer em
 * cada folha:
 *  - cores antigas → paleta V3.1 (índigo para cabeçalhos, cinzentos neutros);
 *  - letra Arial em todo o livro;
 *  - um único formato de euros (sem vermelho automático nos negativos);
 *  - impressão A4 numa página de largura, com o cabeçalho da tabela repetido
 *    (a linha que está fixa no ecrã) e "Página X de Y" no rodapé;
 *  - linhas de TOTAL passam a fórmulas SOMA quando a soma das células de cima
 *    dá exatamente o valor que lá estava (os números nunca mudam).
 */
import { LOGO_MARK_PNG_BASE64 } from './logo-ar24.js';

export const EUR_FMT = '#,##0.00 €;-#,##0.00 €';

// Cor antiga (6 dígitos, maiúsculas) → cor V3.1 (ARGB)
const MAPA_CORES = {
  // azuis antigos → índigo / tinta
  '1E54C7': 'FF4F46E5', '1640A0': 'FF3730A3', 'D6E2F8': 'FFEEF2FF', 'DBEAFE': 'FFEEF2FF',
  '2563EB': 'FF4F46E5', '1E40AF': 'FF3730A3', '1D4ED8': 'FF4338CA', 'BFDBFE': 'FFE0E7FF',
  // verdes
  '10B981': 'FF15803D', 'D1FAE5': 'FFDCFCE7', '047857': 'FF15803D',
  // vermelhos
  'EF4444': 'FFBE123C', 'FEE2E2': 'FFFFE4E6', 'B91C1C': 'FFBE123C',
  // âmbar
  'F59E0B': 'FFB45309', '92400E': 'FFB45309', 'D4A017': 'FFF1F5F9', 'FFD966': 'FFF1F5F9', 'FFE699': 'FFF1F5F9',
  // auditoria antiga (azul-escuro + dourado + marfim)
  '1A2740': 'FF4F46E5', 'D4AF37': 'FFEEF2FF', 'F6F1DE': 'FFF8FAFC', 'FAF8F2': 'FFFFFFFF',
  // texto
  '14182E': 'FF0F172A', '64748B': 'FF5B6B80', '707070': 'FF5B6B80',
};

function corNova(argb) {
  if (!argb || typeof argb !== 'string') return argb;
  const hex = argb.length === 8 ? argb.slice(2).toUpperCase() : argb.toUpperCase();
  if (MAPA_CORES[hex]) return MAPA_CORES[hex];
  return argb.length === 6 ? 'FF' + hex : argb;
}

function recolor(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = Array.isArray(obj) ? [...obj] : { ...obj };
  for (const k of Object.keys(out)) {
    if (k === 'argb') out[k] = corNova(out[k]);
    else if (out[k] && typeof out[k] === 'object') out[k] = recolor(out[k]);
  }
  return out;
}

export { ordemFracao, compararFracao } from '../utils/format.js';

function numero(v) {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && typeof v.result === 'number') return v.result;
  return null;
}
function ehTotal(v) {
  return typeof v === 'string' && /^\s*total\b/i.test(v);
}
function letra(col) {
  let s = ''; let n = col;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Converte totais em fórmulas SOMA quando o valor bate certo com as células de cima. */
function totaisComFormulas(ws) {
  const maxCol = ws.columnCount;
  ws.eachRow((row, rIdx) => {
    let temRotulo = false;
    for (let c = 1; c <= Math.min(maxCol, 8); c++) if (ehTotal(row.getCell(c).value)) { temRotulo = true; break; }
    if (!temRotulo) return;
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      if (typeof cell.value !== 'number') continue;
      // subir enquanto houver números contíguos (ignorando 1 linha em branco logo acima)
      let r = rIdx - 1;
      if (r > 0 && ws.getRow(r).getCell(c).value == null) r--;
      const fim = r; let soma = 0; let n = 0;
      while (r > 0) {
        const v = numero(ws.getRow(r).getCell(c).value);
        if (v === null) break;
        soma += v; n++; r--;
      }
      if (n >= 2 && Math.abs(soma - cell.value) < 0.005) {
        cell.value = { formula: `SUM(${letra(c)}${r + 1}:${letra(c)}${fim})`, result: cell.value };
      }
    }
  });
}

/**
 * Aplica o estilo comum a todas as folhas.
 * @param {object} wb  livro ExcelJS
 * @param {string} nome  nome curto do documento (rodapé)
 */
/**
 * v2.28.18 · símbolo AR24 no topo de cada folha que tem título, à direita da tabela
 * (fora das células usadas). Folhas que começam logo pela tabela ficam sem.
 */
function colocarLogo(wb, ws, logoId) {
  const ySplit = ws.views?.[0]?.ySplit;
  if (ySplit === 1) return;                                   // a linha 1 é o cabeçalho da tabela
  const r1 = ws.getRow(1);
  let preenchidas = 0;
  r1.eachCell({ includeEmpty: false }, c => {
    if (c.isMerged && c.master && c.master.address !== c.address) return;   // célula escrava de uma fusão
    if (c.value !== null && c.value !== '') preenchidas++;
  });
  if (preenchidas !== 1 || typeof r1.getCell(1).value !== 'string') return;   // sem título simples em A1
  // última coluna do título (fusão de A1) ou da folha
  let ultima = Math.max(1, ws.columnCount || 1);
  if (r1.getCell(1).isMerged) {
    let c = 1;
    while (c < 60 && r1.getCell(c + 1).isMerged && r1.getCell(c + 1).master?.address === 'A1') c++;
    ultima = c;
  }
  // fora da tabela: logo a seguir à última coluna usada, para nunca tapar título nem dados
  const LADO = 44;                                            // px
  const depois = Math.max(ultima, ws.columnCount || 1);
  ws.addImage(logoId, { tl: { col: depois + 0.15, row: 0.15 }, ext: { width: LADO, height: LADO }, editAs: 'absolute' });
  // garantir espaço para o símbolo nas linhas de título
  const alturaTitulo = [1, 2].reduce((h, n) => h + (ws.getRow(n).height || 15), 0);
  if (alturaTitulo < 36) ws.getRow(1).height = 22;
}

export function finalizarLivro(wb, nome = '') {
  let logoId = null;
  try { logoId = wb.addImage({ base64: LOGO_MARK_PNG_BASE64, extension: 'png' }); } catch (e) { console.warn('[excel] logótipo:', e); }
  wb.creator = 'Gestão do Condomínio AR24';
  wb.eachSheet(ws => {
    // cores, letra e formatos
    ws.eachRow({ includeEmpty: false }, row => {
      row.eachCell({ includeEmpty: true }, cell => {
        if (cell.fill) cell.fill = recolor(cell.fill);
        if (cell.border) cell.border = recolor(cell.border);
        cell.font = { ...recolor(cell.font || {}), name: 'Arial' };
        if (typeof cell.numFmt === 'string' && cell.numFmt.includes('€')) cell.numFmt = EUR_FMT;
      });
    });
    ws.columns?.forEach(col => {
      if (typeof col.numFmt === 'string' && col.numFmt.includes('€')) col.numFmt = EUR_FMT;
    });
    if (ws.properties?.tabColor) ws.properties.tabColor = recolor(ws.properties.tabColor);
    if (logoId !== null) { try { colocarLogo(wb, ws, logoId); } catch (e) { console.warn('[excel] logótipo na folha:', e); } }

    totaisComFormulas(ws);

    // impressão
    const atual = ws.pageSetup || {};
    const larga = ws.columnCount > 6;
    ws.pageSetup = {
      ...atual,
      paperSize: 9,
      orientation: atual.orientation && atual.orientation !== 'portrait' ? atual.orientation : (larga ? 'landscape' : 'portrait'),
      fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.25 },
    };
    const ySplit = ws.views?.[0]?.ySplit;
    if (ySplit) ws.pageSetup.printTitlesRow = `${ySplit}:${ySplit}`;
    ws.headerFooter = {
      oddFooter: `&L&8Condomínio AR24${nome ? ' · ' + nome : ''}&R&8Página &P de &N`,
    };
  });
}
