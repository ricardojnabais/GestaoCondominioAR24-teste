/**
 * Página: Backup e restauro · Admin
 *
 *  - Fazer backup completo (JSON, lido do servidor)
 *  - Restaurar de um ficheiro de backup (substitui todos os dados; com pré-visualização)
 *  - Exportar Excel de auditoria anual dos recibos
 */

import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import { icon } from '../icons.js';
import * as auditoria from '../../modules/auditoria-recibos.js';
import * as dialogo from '../dialogo.js';

let containerRef = null;
let snapshotPendente = null;

export async function render(container) {
  containerRef = container;
  snapshotPendente = null;

  container.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand" id="brand">
          <div class="brand-mark">${icon('logo-mark', 'brand-mark-svg')}</div>
          <div class="brand-text">
            <div class="name">Gestão do Condomínio AR24</div>
            <div class="sub">Av. Amália Rodrigues · 24</div>
          </div>
        </div>
        <div class="header-actions">
          <button class="btn-hamburger" id="hamburger"><span class="hl"></span><span class="hl"></span><span class="hl"></span></button>
        </div>
      </header>
      <main class="main main-pc pc-imp">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Definições · Manutenção</div>
              <h1>Importar Dados</h1>
            </div>
          </div>
        </div>

        <div class="settings-card" style="margin-bottom:14px">
          <h3 style="margin:0 0 8px 0;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--primary)">Cópia de segurança (backup)</h3>
          <p style="margin:0;font-size:13px;color:var(--text)">
            Guarda uma cópia completa dos dados (lida do servidor). No telemóvel, aparece o menu de partilha — escolhe o <strong>Google Drive</strong> ou <strong>Ficheiros</strong> para guardar.
          </p>
          <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
            <button class="btn primary" id="btn-export-backup">↓ Fazer backup</button>
          </div>
        </div>

        <div class="settings-card" style="margin-bottom:14px">
          <h3 style="margin:0 0 8px 0;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--primary)">Restaurar de um backup</h3>
          <p style="margin:0 0 10px 0;font-size:13px;color:var(--text-muted)">
            Só para recuperação. Importar um ficheiro <strong>substitui TODOS os dados atuais</strong>. Faz um backup antes.
          </p>
          <input type="file" id="file-input" accept=".json,application/json" style="display:none">
          <button class="btn ghost" id="btn-pick-file">Escolher ficheiro de backup…</button>
          <span id="file-name" style="margin-left:8px;font-size:12px;color:var(--text-muted)"></span>
        </div>

        <div id="preview-area"></div>

        <div id="msg-area"></div>

        <div class="settings-card" style="margin-top:24px;border-color:#2d8659">
          <h3 style="margin:0 0 8px 0;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#2d8659">Auditoria · Exportação Anual</h3>
          <p style="margin:0 0 12px 0;font-size:13px;color:var(--text)">
            Exporta os recibos do ano selecionado em formato de auditoria (Excel com 4 folhas: Recibos · Resumo Mensal · Por Condómino · Condóminos).
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <label style="font-size:13px;color:var(--text)">Ano:</label>
            <select id="audit-ano" style="padding:6px 10px;border:1.5px solid var(--border);border-radius:6px;font-family:inherit;font-size:13px"></select>
            <button class="btn primary" id="btn-export-auditoria">📊 Exportar Excel Auditoria</button>
          </div>
          <div id="aud-export-log" style="margin-top:10px;font-family:'JetBrains Mono',monospace;font-size:11px;color:#2d8659;display:none"></div>
        </div>
      </main>
    </div>
  `;

  containerRef.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  containerRef.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));

  containerRef.querySelector('#btn-export-backup').addEventListener('click', exportBackup);
  containerRef.querySelector('#btn-pick-file').addEventListener('click', () => {
    containerRef.querySelector('#file-input').click();
  });
  containerRef.querySelector('#file-input').addEventListener('change', onFilePicked);

  // Auditoria · selector de ano (anos com recibos, >= 2026)
  await popularAnosAuditoria();
  containerRef.querySelector('#btn-export-auditoria').addEventListener('click', exportAuditoriaClick);
}

async function popularAnosAuditoria() {
  const sel = containerRef.querySelector('#audit-ano');
  if (!sel) return;
  // Buscar anos com recibos · só >= 2026 (anos anteriores são históricos não auditáveis)
  const recibos = await store.listDocs('receipts');
  const anos = [...new Set(recibos.map(r => r.ano).filter(a => typeof a === 'number' && a >= 2026))].sort((a, b) => b - a);
  // Garantir que o ano atual está sempre presente
  const anoAtual = new Date().getFullYear();
  if (anoAtual >= 2026 && !anos.includes(anoAtual)) anos.unshift(anoAtual);
  if (anos.length === 0) anos.push(2026);
  sel.innerHTML = anos.map(a => `<option value="${a}">${a}</option>`).join('');
}

// ─────────────── AUDITORIA ───────────────

async function exportAuditoriaClick() {
  const btn = containerRef.querySelector('#btn-export-auditoria');
  const sel = containerRef.querySelector('#audit-ano');
  const ano = parseInt(sel.value, 10);
  const logEl = containerRef.querySelector('#aud-export-log');
  btn.disabled = true; btn.textContent = 'A gerar…';
  logEl.style.display = '';
  logEl.textContent = `A exportar recibos de ${ano}…`;
  try {
    const filename = await auditoria.exportarAuditoria(ano);
    logEl.textContent = `✓ Exportado: ${filename}`;
  } catch (e) {
    logEl.style.color = '#c0392b';
    logEl.textContent = `✗ ${e.message}`;
    await dialogo.avisar('Erro a exportar: ' + e.message);
  } finally {
    btn.disabled = false; btn.textContent = '📊 Exportar Excel Auditoria';
  }
}

async function exportBackup() {
  try {
    const dump = await store.exportAll();
    const totalDocs = Object.values(dump).reduce((s, v) => s + (Array.isArray(v) ? v.length : 0), 0);
    if (totalDocs === 0) throw new Error('backup vazio — verifica que estás ligado ao Firestore.');
    const json = JSON.stringify(dump, null, 2);
    const filename = `backup-AR24-${new Date().toISOString().slice(0, 10)}.json`;

    // No telemóvel: abrir o menu de partilha para guardar direto no Drive/Ficheiros.
    try {
      const file = new File([json], filename, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Backup AR24' });
        showMsg(`✓ Backup pronto · ${totalDocs} documentos. Escolhe o Google Drive no menu de partilha.`, 'ok');
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') { showMsg('Partilha cancelada.', 'error'); return; }
      // qualquer outro erro de partilha → cai no descarregamento normal
    }

    // Computador (ou se a partilha não estiver disponível): descarregar ficheiro.
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showMsg(`✓ Backup exportado · ${totalDocs} documentos.`, 'ok');
  } catch (e) {
    showMsg('Erro ao exportar: ' + e.message, 'error');
  }
}

function onFilePicked(e) {
  const file = e.target.files[0];
  if (!file) return;
  containerRef.querySelector('#file-name').textContent = file.name;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const json = JSON.parse(ev.target.result);
      snapshotPendente = json;
      renderPreview(json, file.name);
    } catch (err) {
      showMsg('JSON inválido: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
}

function renderPreview(snapshot, fonteLabel) {
  const area = containerRef.querySelector('#preview-area');
  // Tentar 2 estruturas: snapshot estruturado OU dump bruto
  const isEstruturado = snapshot.tenants && Array.isArray(snapshot.tenants);
  let resumo;
  if (isEstruturado) {
    resumo = {
      tenants: (snapshot.tenants || []).length,
      rubricas: (snapshot.rubricas || []).length,
      recibos: (snapshot.receipts || []).length,
      despesas: (snapshot.pagamentosDespesa || []).length,
      planos: (snapshot.planos || []).length,
      prestacoes: (snapshot.prestacoes || []).length,
      orcamentos: (snapshot.orcamentos || []).length,
      outrosRecebimentos: (snapshot.outrosRecebimentos || []).length,
      comunicacoes: (snapshot.comunicacoes || []).length,
    };
  } else {
    // Dump bruto (formato exportAll)
    resumo = Object.fromEntries(
      Object.entries(snapshot).map(([k, v]) => [k, Array.isArray(v) ? v.length : 1])
    );
  }
  const info = snapshot.__importInfo
    ? `<p style="margin:0 0 10px 0;font-size:12px;color:var(--text-muted)">
         Gerado: ${snapshot.__importInfo.geradoEm || '—'} ·
         Período: ${snapshot.__importInfo.periodo || '—'}
       </p>`
    : '';

  area.innerHTML = `
    <div class="settings-card" style="border-color:var(--amber)">
      <h3 style="margin:0 0 6px 0;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--primary)">Pré-visualização · ${escapeHtml(fonteLabel)}</h3>
      ${info}
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;margin-bottom:12px">
        ${Object.entries(resumo).map(([k, v]) => `
          <div style="background:var(--blue-50);padding:8px 10px;border-radius:6px">
            <div style="font-size:10px;text-transform:uppercase;color:var(--text-muted);font-weight:600">${escapeHtml(k)}</div>
            <div style="font-size:18px;font-weight:700;color:var(--primary)">${v}</div>
          </div>
        `).join('')}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
        <button class="btn ghost" id="btn-cancel">Cancelar</button>
        <button class="btn primary btn-danger" id="btn-confirm">⚠ Apagar Tudo e Importar</button>
      </div>
    </div>
  `;

  area.querySelector('#btn-cancel').addEventListener('click', () => {
    snapshotPendente = null;
    area.innerHTML = '';
  });
  area.querySelector('#btn-confirm').addEventListener('click', confirmarImportacao);
}

async function confirmarImportacao() {
  if (!snapshotPendente) return;
  if (!await dialogo.confirmar('Última confirmação: vais APAGAR TUDO o que está atualmente na app e substituir pelo snapshot. Continuar?')) {
    return;
  }
  try {
    const isEstruturado = snapshotPendente.tenants && Array.isArray(snapshotPendente.tenants);
    if (isEstruturado) {
      const res = store.importarSnapshot(snapshotPendente);
      showMsg(`✓ Importação concluída. ${Object.entries(res.contagens).map(([k,v]) => `${k}: ${v}`).join(' · ')}`, 'ok');
    } else {
      store.importAll(snapshotPendente);
      showMsg('✓ Importação concluída.', 'ok');
    }
    setTimeout(() => {
      location.reload();
    }, 1500);
  } catch (e) {
    showMsg('Erro: ' + e.message, 'error');
  }
}

function showMsg(text, kind) {
  const el = containerRef.querySelector('#msg-area');
  el.innerHTML = `<div class="save-msg save-msg-${kind}" style="margin-top:12px;padding:10px 14px;border-radius:8px;font-size:13px">${escapeHtml(text)}</div>`;
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
