/**
 * v02.33 · Bibliotecas pesadas carregadas só quando são precisas.
 *
 * ExcelJS (~950 KB) e jsPDF (~420 KB) deixaram de estar no index.html: só servem para
 * exportar Excel e gerar PDF, e atrasavam cada abertura da app para metade do tempo.
 * Ficam guardadas pelo service worker depois da primeira utilização.
 */
const pendentes = {};

function carregar(src, pronto, nome) {
  if (pronto()) return Promise.resolve();
  if (typeof document === 'undefined') return Promise.reject(new Error(`${nome} não está disponível.`));
  if (!pendentes[src]) {
    pendentes[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => (pronto() ? resolve() : reject(new Error(`${nome} não ficou disponível.`)));
      s.onerror = () => {
        delete pendentes[src];
        s.remove();
        reject(new Error(`Não foi possível carregar ${nome}. Verifique a ligação à internet e tente outra vez.`));
      };
      document.head.appendChild(s);
    });
  }
  return pendentes[src];
}

/** Garante window.ExcelJS (exportações Excel). */
export const garantirExcelJS = () => carregar('vendor/exceljs.min.js', () => !!globalThis.ExcelJS, 'a biblioteca de Excel');

/** Garante window.jspdf (recibos, declarações e outros PDF). */
export const garantirJsPDF = () => carregar('vendor/jspdf.umd.min.js', () => !!globalThis.jspdf, 'a biblioteca de PDF');
