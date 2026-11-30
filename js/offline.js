import { setOnlineStatus } from "./state.js";
import { supabaseClient, isSupabaseConfigured } from "./supabase.js";
import { showToast } from "./ui.js";

const QUEUE_KEY = "pipa.offlineQueue";
const QUEUE_UPDATED_EVENT = "pipa:offline-queue-updated";

let isSyncing = false;

export function readQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
}

function writeQueue(queue) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  renderConnectionStatus();
  window.dispatchEvent(new CustomEvent(QUEUE_UPDATED_EVENT, { detail: { queue } }));
}

export function enqueueOfflineAction(action) {
  const queue = readQueue();
  queue.push({
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    originRoute: window.location.hash || "#/dashboard",
    attempts: 0,
    status: "pendente",
    ...action
  });
  writeQueue(queue);
}

export function clearQueue() {
  localStorage.removeItem(QUEUE_KEY);
  renderConnectionStatus();
  window.dispatchEvent(new CustomEvent(QUEUE_UPDATED_EVENT, { detail: { queue: [] } }));
}

export function removeQueuedAction(id) {
  const nextQueue = readQueue().filter((action) => action.id !== id);
  writeQueue(nextQueue);
}

export function getQueueSummary() {
  const queue = readQueue();
  const failed = queue.filter((action) => action.lastError).length;
  const withAttempts = queue.filter((action) => Number(action.attempts || 0) > 0).length;
  const byTable = countBy(queue, "table");
  const byOrigin = countBy(queue, "originRoute");
  const dates = queue.map((action) => action.createdAt).filter(Boolean).sort();
  return {
    total: queue.length,
    failed,
    withAttempts,
    pending: queue.length - failed,
    byTable,
    byOrigin,
    oldestAt: dates[0] || null,
    newestAt: dates.at(-1) || null
  };
}

export function getQueueExportData() {
  return {
    app: "Pipa Entregas",
    version: 1,
    exportedAt: new Date().toISOString(),
    summary: getQueueSummary(),
    queue: readQueue()
  };
}

export function downloadQueueBackup() {
  const data = getQueueExportData();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  const date = new Date().toISOString().slice(0, 10);
  link.href = URL.createObjectURL(blob);
  link.download = `fila-offline-pipa-${date}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function isQueueSyncing() {
  return isSyncing;
}

export function enqueueSupabaseMutation({ table, operation, payload, match = null, options = null, label = "Alteracao", warnings = [] }) {
  enqueueOfflineAction({
    type: "supabase-mutation",
    table,
    operation,
    payload,
    match,
    options,
    label,
    warnings
  });
  showToast(`${label} salvo localmente. Sera sincronizado quando a internet voltar.`);
}

export async function syncOfflineQueue({ actionId = null, silent = false } = {}) {
  if (isSyncing) {
    return { synced: 0, failed: readQueue().length, skipped: true };
  }

  const queue = readQueue();
  if (!queue.length || !navigator.onLine || !isSupabaseConfigured()) {
    renderConnectionStatus();
    return { synced: 0, failed: queue.length };
  }

  isSyncing = true;
  const remaining = [];
  let synced = 0;

  for (const action of queue) {
    if (actionId && action.id !== actionId) {
      remaining.push(action);
      continue;
    }

    try {
      await executeQueuedAction(action);
      synced += 1;
    } catch (error) {
      remaining.push({
        ...action,
        attempts: Number(action.attempts || 0) + 1,
        status: "erro",
        lastError: error.message || "Falha ao sincronizar",
        lastAttemptAt: new Date().toISOString()
      });
    }
  }

  isSyncing = false;
  writeQueue(remaining);

  if (synced > 0 && !silent) {
    showToast(`${synced} alteracao${synced === 1 ? "" : "es"} sincronizada${synced === 1 ? "" : "s"}.`);
    window.dispatchEvent(new CustomEvent("pipa:offline-sync-complete", { detail: { synced, failed: remaining.length } }));
  }

  if (remaining.length > 0 && !silent) {
    showToast(`${remaining.length} alteracao${remaining.length === 1 ? "" : "es"} ainda pendente${remaining.length === 1 ? "" : "s"}.`);
  }

  return { synced, failed: remaining.length };
}

async function executeQueuedAction(action) {
  if (action.type !== "supabase-mutation") {
    return;
  }

  let query;
  if (action.operation === "insert") {
    query = supabaseClient.from(action.table).insert(action.payload);
  } else if (action.operation === "update") {
    if (!action.match || !Object.keys(action.match).length) {
      throw new Error("Atualizacao offline sem filtro.");
    }
    query = supabaseClient.from(action.table).update(action.payload);
    Object.entries(action.match || {}).forEach(([field, value]) => {
      query = query.eq(field, value);
    });
  } else if (action.operation === "upsert") {
    query = supabaseClient.from(action.table).upsert(action.payload, action.options || undefined);
  } else {
    throw new Error("Operacao offline desconhecida.");
  }

  const { error } = await query;
  if (error) {
    throw new Error(error.message);
  }
}

export function getConnectionLabel() {
  return navigator.onLine ? "Online" : "Offline";
}

export function renderConnectionStatus() {
  const status = document.querySelector("#connection-status");
  const pending = document.querySelector("#pending-sync-count");
  const queue = readQueue();
  const failed = queue.filter((action) => action.lastError).length;

  if (status) {
    status.textContent = getConnectionLabel();
    status.classList.toggle("offline", !navigator.onLine);
    status.classList.toggle("warning", failed > 0);
  }

  if (pending) {
    pending.textContent = failed
      ? `${queue.length} pendente${queue.length === 1 ? "" : "s"} · ${failed} erro${failed === 1 ? "" : "s"}`
      : `${queue.length} pendente${queue.length === 1 ? "" : "s"}`;
    pending.title = queue.length
      ? "Existem alteracoes aguardando sincronizacao."
      : "Sem pendencias de sincronizacao.";
  }
}

function countBy(queue, field) {
  return queue.reduce((accumulator, action) => {
    const key = action[field] || "nao_informado";
    accumulator[key] = (accumulator[key] || 0) + 1;
    return accumulator;
  }, {});
}

export function setupConnectivityListeners() {
  window.addEventListener("online", async () => {
    setOnlineStatus(true);
    renderConnectionStatus();
    showToast("Conexao restaurada. Sincronizando pendencias.");
    await syncOfflineQueue();
  });

  window.addEventListener("offline", () => {
    setOnlineStatus(false);
    renderConnectionStatus();
    showToast("Sem internet. Alteracoes podem ser salvas localmente.");
  });

  renderConnectionStatus();
}

export async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.register("./service-worker.js");
    return registration;
  } catch (error) {
    console.warn("Falha ao registrar service worker", error);
    return null;
  }
}
