import { bindPagination, getPageItems, normalizePage, renderPagination } from "./pagination.js";
import { clearQueue, downloadQueueBackup, getConnectionLabel, getQueueSummary, isQueueSyncing, readQueue, removeQueuedAction, renderConnectionStatus, syncOfflineQueue } from "./offline.js";
import { isSupabaseConfigured } from "./supabase.js";
import { showToast } from "./ui.js";

const app = document.querySelector("#app");

let listenerBound = false;
const syncState = {
  currentPage: 1,
  searchTerm: "",
  tableFilter: "",
  statusFilter: ""
};

export function renderSincronizacaoPage() {
  if (!app) {
    return;
  }

  renderSyncPage();

  if (!listenerBound) {
    window.addEventListener("pipa:offline-queue-updated", () => {
      if (window.location.hash === "#/sincronizacao") {
        renderSyncPage();
      }
    });
    listenerBound = true;
  }
}

function renderSyncPage() {
  const queue = readQueue();
  const filteredQueue = getFilteredQueue(queue);
  const summary = getQueueSummary();
  const syncing = isQueueSyncing();
  const canSync = navigator.onLine && isSupabaseConfigured() && queue.length > 0 && !syncing;
  syncState.currentPage = normalizePage(syncState.currentPage, filteredQueue.length);
  const pageItems = getPageItems(filteredQueue, syncState.currentPage);

  app.innerHTML = `
    <section class="section-stack">
      <div class="status-bar">
        <div>
          <strong>Sincronizacao</strong>
          <div>${getConnectionLabel()} · ${summary.total} pendente${summary.total === 1 ? "" : "s"}${summary.failed ? ` · ${summary.failed} com erro` : ""}</div>
        </div>
        <div>
          <span class="connection-status" id="connection-status">Online</span>
          <div id="pending-sync-count">0 pendentes</div>
        </div>
      </div>

      <section class="dashboard-grid">
        ${metricCard("Pendentes", summary.total)}
        ${metricCard("Com erro", summary.failed)}
        ${metricCard("Tentadas", summary.withAttempts)}
        ${metricCard("Conexao", getConnectionLabel())}
      </section>

      <section class="panel">
        <h2 class="panel-title">Resumo da fila</h2>
        ${renderQueueSummary(summary)}
      </section>

      <section class="panel">
        <div class="panel-heading">
          <div>
            <h2 class="panel-title">Fila offline</h2>
            <p class="field-hint">Alteracoes feitas sem internet ficam aqui ate serem enviadas ao Supabase.</p>
          </div>
          <div class="inline-actions">
            <button class="button compact-button" type="button" id="sync-all-button" ${canSync ? "" : "disabled"}>${syncing ? "Sincronizando..." : "Sincronizar agora"}</button>
            <button class="ghost-button compact-button" type="button" id="export-queue-button" ${queue.length ? "" : "disabled"}>Exportar JSON</button>
            <button class="ghost-button compact-button danger-text" type="button" id="clear-queue-button" ${queue.length ? "" : "disabled"}>Descartar fila</button>
          </div>
        </div>
        <div class="toolbar sync-toolbar">
          <div class="field search-field">
            <label for="sync-search">Buscar</label>
            <input id="sync-search" type="search" placeholder="Tabela, origem, acao ou erro" value="${escapeAttribute(syncState.searchTerm)}">
          </div>
          ${selectField("sync-table-filter", "Tabela", syncState.tableFilter, getTableOptions(queue))}
          ${selectField("sync-status-filter", "Status", syncState.statusFilter, getStatusOptions())}
        </div>
        ${renderQueueNotice(queue)}
        <div class="list sync-list">
          ${filteredQueue.length ? pageItems.map(renderQueueItem).join("") + renderPagination(filteredQueue.length, syncState.currentPage) : `<div class="empty-state">Nenhuma alteracao encontrada.</div>`}
        </div>
      </section>
    </section>
  `;

  bindSyncEvents();
  renderConnectionStatus();
}

function bindSyncEvents() {
  document.querySelector("#sync-all-button")?.addEventListener("click", async () => {
    const result = await syncOfflineQueue();
    showToast(result.synced ? "Sincronizacao executada." : "Nada foi sincronizado agora.");
    renderSyncPage();
  });

  document.querySelector("#export-queue-button")?.addEventListener("click", () => {
    downloadQueueBackup();
    showToast("Fila offline exportada.");
  });

  document.querySelector("#clear-queue-button")?.addEventListener("click", () => {
    const queue = readQueue();
    if (!queue.length) {
      return;
    }

    const confirmed = window.confirm("Descartar todas as alteracoes pendentes? Essa acao nao envia os dados ao Supabase.");
    if (!confirmed) {
      return;
    }

    clearQueue();
    showToast("Fila offline descartada.");
    renderSyncPage();
  });

  bindQueueItemEvents();

  document.querySelector("#sync-search")?.addEventListener("input", (event) => {
    syncState.searchTerm = event.target.value;
    syncState.currentPage = 1;
    renderFilteredQueueList();
  });

  document.querySelector("#sync-table-filter")?.addEventListener("change", (event) => {
    syncState.tableFilter = event.target.value;
    syncState.currentPage = 1;
    renderFilteredQueueList();
  });

  document.querySelector("#sync-status-filter")?.addEventListener("change", (event) => {
    syncState.statusFilter = event.target.value;
    syncState.currentPage = 1;
    renderFilteredQueueList();
  });

  bindPagination(document.querySelector(".sync-list") || document, (page) => {
    syncState.currentPage = page;
    renderFilteredQueueList();
  });
}

function renderFilteredQueueList() {
  const list = document.querySelector(".sync-list");
  if (!list) {
    return;
  }

  const filteredQueue = getFilteredQueue(readQueue());
  syncState.currentPage = normalizePage(syncState.currentPage, filteredQueue.length);
  const pageItems = getPageItems(filteredQueue, syncState.currentPage);
  list.innerHTML = filteredQueue.length
    ? pageItems.map(renderQueueItem).join("") + renderPagination(filteredQueue.length, syncState.currentPage)
    : `<div class="empty-state">Nenhuma alteracao encontrada.</div>`;

  bindQueueItemEvents();
  bindPagination(list, (page) => {
    syncState.currentPage = page;
    renderFilteredQueueList();
  });
}

function bindQueueItemEvents() {
  document.querySelectorAll("[data-sync-one]").forEach((button) => {
    button.addEventListener("click", async () => {
      await syncOfflineQueue({ actionId: button.dataset.syncOne });
      renderSyncPage();
    });
  });

  document.querySelectorAll("[data-discard-one]").forEach((button) => {
    button.addEventListener("click", () => {
      const confirmed = window.confirm("Descartar esta alteracao pendente?");
      if (!confirmed) {
        return;
      }

      removeQueuedAction(button.dataset.discardOne);
      showToast("Pendencia descartada.");
      renderSyncPage();
    });
  });
}

function renderQueueNotice(queue) {
  if (!navigator.onLine) {
    return `<div class="alert-item sync-notice">Sem internet. Voce pode continuar usando o app; a sincronizacao sera tentada quando a conexao voltar.</div>`;
  }

  if (!isSupabaseConfigured()) {
    return `<div class="alert-item sync-notice">Supabase nao configurado. A fila nao pode ser enviada.</div>`;
  }

  if (queue.some((action) => action.lastError)) {
    return `<div class="alert-item sync-notice">Algumas pendencias falharam. Abra o erro abaixo, corrija o dado se necessario e tente novamente.</div>`;
  }

  return "";
}

function renderQueueItem(action) {
  const canSyncItem = navigator.onLine && isSupabaseConfigured();
  return `
    <article class="list-item sync-item">
      <div class="item-main">
        <strong>${escapeHtml(action.label || "Alteracao pendente")}</strong>
        <span>${formatOperation(action.operation)} em ${escapeHtml(formatTableName(action.table))} · ${formatDateTime(action.createdAt)}</span>
        <span>Origem: ${escapeHtml(formatRoute(action.originRoute))} · Tentativas: ${Number(action.attempts || 0)}</span>
        ${action.lastAttemptAt ? `<span>Ultima tentativa: ${formatDateTime(action.lastAttemptAt)}</span>` : ""}
      </div>
      <span class="status-pill ${action.lastError ? "warning" : "pending"}">${action.lastError ? "Com erro" : "Pendente"}</span>
      ${renderActionWarnings(action)}
      ${action.lastError ? `<p class="sync-error">${escapeHtml(action.lastError)}</p>` : ""}
      <details class="sync-payload">
        <summary>Ver dados salvos</summary>
        <pre>${escapeHtml(summarizeAction(action))}</pre>
      </details>
      <div class="button-row">
        <button class="ghost-button compact-button" type="button" data-sync-one="${escapeAttribute(action.id)}" ${canSyncItem ? "" : "disabled"}>Tentar agora</button>
        <button class="ghost-button compact-button danger-text" type="button" data-discard-one="${escapeAttribute(action.id)}">Descartar</button>
      </div>
    </article>
  `;
}

function renderActionWarnings(action) {
  const warnings = Array.isArray(action.warnings) ? action.warnings.filter(Boolean) : [];
  if (!warnings.length) {
    return "";
  }

  return `
    <div class="sync-warning-list">
      ${warnings.map((warning) => `<p>${escapeHtml(warning)}</p>`).join("")}
    </div>
  `;
}

function renderQueueSummary(summary) {
  if (!summary.total) {
    return `<div class="empty-state">Sem alteracoes offline no momento.</div>`;
  }

  return `
    <div class="sync-summary-grid">
      ${summaryBlock("Periodo", [
        ["Mais antiga", formatDateTime(summary.oldestAt)],
        ["Mais recente", formatDateTime(summary.newestAt)]
      ])}
      ${summaryBlock("Por tabela", objectEntries(summary.byTable).map(([key, value]) => [formatTableName(key), value]))}
      ${summaryBlock("Por origem", objectEntries(summary.byOrigin).map(([key, value]) => [formatRoute(key), value]))}
    </div>
  `;
}

function summaryBlock(title, rows) {
  return `
    <div class="sync-summary-card">
      <strong>${escapeHtml(title)}</strong>
      <div class="sync-summary-rows">
        ${rows.length ? rows.map(([label, value]) => `
          <div>
            <span>${escapeHtml(label)}</span>
            <b>${escapeHtml(value)}</b>
          </div>
        `).join("") : `<span class="field-hint">Sem dados.</span>`}
      </div>
    </div>
  `;
}

function metricCard(label, value) {
  return `
    <article class="card metric">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </article>
  `;
}

function summarizeAction(action) {
  const summary = {
    id: action.id,
    criado_em: action.createdAt,
    ultima_tentativa: action.lastAttemptAt,
    tentativas: action.attempts,
    erro: action.lastError,
    avisos: action.warnings,
    tabela: action.table,
    operacao: action.operation,
    filtro: action.match,
    dados: action.payload
  };
  return JSON.stringify(summary, null, 2);
}

function getFilteredQueue(queue) {
  const term = normalize(syncState.searchTerm);
  return queue.filter((action) => {
    const status = action.lastError ? "erro" : "pendente";
    const searchable = normalize([
      action.label,
      action.table,
      action.operation,
      action.originRoute,
      action.lastError,
      JSON.stringify(action.match || {}),
      JSON.stringify(action.payload || {})
    ].join(" "));

    return (!syncState.tableFilter || action.table === syncState.tableFilter)
      && (!syncState.statusFilter || status === syncState.statusFilter)
      && (!term || searchable.includes(term));
  });
}

function getTableOptions(queue) {
  const tables = [...new Set(queue.map((action) => action.table).filter(Boolean))].sort();
  return [["", "Todas"], ...tables.map((table) => [table, formatTableName(table)])];
}

function getStatusOptions() {
  return [
    ["", "Todos"],
    ["pendente", "Pendentes"],
    ["erro", "Com erro"]
  ];
}

function selectField(name, label, selectedValue, options) {
  return `
    <div class="field">
      <label for="${name}">${label}</label>
      <select id="${name}" name="${name}">
        ${options.map(([value, labelText]) => `<option value="${escapeAttribute(value)}" ${value === selectedValue ? "selected" : ""}>${escapeHtml(labelText)}</option>`).join("")}
      </select>
    </div>
  `;
}

function objectEntries(object) {
  return Object.entries(object || {}).sort((a, b) => b[1] - a[1]);
}

function formatTableName(table) {
  const labels = {
    clientes: "Clientes",
    locais_entrega: "Locais de entrega",
    pedidos: "Pedidos",
    agenda_entregas: "Agenda",
    entregas: "Entregas",
    reservatorios_entrega: "Reservatorios",
    pagamentos: "Pagamentos",
    combustiveis: "Combustivel",
    despesas: "Despesas"
  };

  return labels[table] || table || "-";
}

function formatRoute(route) {
  const labels = {
    "#/dashboard": "Painel",
    "#/clientes": "Clientes",
    "#/pedidos": "Pedidos",
    "#/rota": "Rota",
    "#/financeiro": "Financeiro",
    "#/sincronizacao": "Sincronizacao"
  };

  return labels[route] || route || "-";
}

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function formatOperation(operation) {
  const labels = {
    insert: "Criacao",
    update: "Atualizacao",
    upsert: "Criacao/atualizacao"
  };

  return labels[operation] || operation || "Alteracao";
}

function formatDateTime(value) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(new Date(value));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}
