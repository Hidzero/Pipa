import { buildWhatsAppAnchor, getActivePaymentMethodOptions, getCompanyPreferences, loadCompanyContext } from "./empresa.js";
import { loadDeliveryHistory, recordStatusHistory, renderTimeline } from "./historico.js";
import { enqueueSupabaseMutation, renderConnectionStatus } from "./offline.js";
import { bindPagination, getPageItems, normalizePage, renderPagination } from "./pagination.js";
import { canOperateDeliveries, isAdmin, isDriverEmployee, isSupervisor } from "./permissions.js";
import { getCurrentProfile } from "./state.js";
import { supabaseClient, isSupabaseConfigured } from "./supabase.js";
import { applyEmployeeScope, employeeIdInScope, filterByEmployeeScope, loadVisibleEmployeeIds } from "./team-scope.js";
import { showToast } from "./ui.js";

const app = document.querySelector("#app");

const routeState = {
  agenda: [],
  pedidos: [],
  clientes: [],
  locais: [],
  caminhoes: [],
  motoristas: [],
  entregas: [],
  reservoirCount: 4,
  activeDeliveryFormId: null,
  signatureHasDrawing: false,
  selectedScheduleId: null,
  currentPage: 1,
  routeDate: toInputDate(new Date()),
  motoristaFilter: "",
  visibleEmployeeIds: null,
  statusView: "pendentes",
  isLoading: false
};

const orderStatuses = [
  ["aguardando_confirmacao", "Aguardando confirmacao"],
  ["confirmado", "Confirmado"],
  ["agendado", "Agendado"],
  ["em_rota", "Em rota"],
  ["em_entrega", "Em entrega"],
  ["concluido", "Concluido"],
  ["cancelado", "Cancelado"]
];

const paymentMethods = [
  ["", "Nao informado"],
  ["dinheiro", "Dinheiro"],
  ["pix", "Pix"],
  ["cartao_credito", "Cartao de credito"],
  ["cartao_debito", "Cartao de debito"],
  ["boleto", "Boleto"],
  ["transferencia", "Transferencia"],
  ["outro", "Outro"]
];

export async function renderRotaPage() {
  if (!app) {
    return;
  }

  if (!isSupabaseConfigured()) {
    renderUnavailable("Configure o Supabase para carregar a rota.");
    return;
  }

  const profile = getCurrentProfile();
  if (!profile?.empresa_id) {
    renderUnavailable("Perfil sem empresa vinculada.");
    return;
  }

  if (isDriverEmployee(profile)) {
    routeState.motoristaFilter = profile.id;
  }

  routeState.visibleEmployeeIds = await loadVisibleEmployeeIds();
  renderShell();
  bindShellEvents();
  await Promise.all([loadCompanyContext(), loadClientes(), loadLocais(), loadCaminhoes(), loadMotoristas(), loadPedidos()]);
  renderShell();
  bindShellEvents();
  await loadRoute();
}

function renderShell() {
  const profile = getCurrentProfile();
  const driverView = isDriverEmployee(profile);

  app.innerHTML = `
    <section class="section-stack">
      <div class="status-bar">
        <div>
          <strong>Rota do dia</strong>
          <div id="rota-count">Carregando...</div>
        </div>
        <div>
          <span class="connection-status" id="connection-status">Online</span>
          <div id="pending-sync-count">0 pendentes</div>
        </div>
      </div>

      <section class="panel">
        <div class="toolbar route-toolbar">
          <div class="field">
            <label for="route-date">Data</label>
            <input id="route-date" type="date" value="${routeState.routeDate}">
          </div>
          ${driverView ? "" : selectField("route-driver-filter", "Motorista", routeState.motoristaFilter, getDriverOptions("Todos os motoristas"))}
          <div class="button-row">
            <button class="ghost-button compact-button" type="button" id="previous-route-date">Anterior</button>
            <button class="ghost-button compact-button" type="button" id="today-route-date">Hoje</button>
            <button class="ghost-button compact-button" type="button" id="next-route-date">Proximo</button>
          </div>
        </div>
        <div class="segmented-control route-view-tabs" role="tablist" aria-label="Filtro de entregas da rota">
          ${routeViewButton("pendentes", "Pendentes")}
          ${routeViewButton("concluidas", "Concluidas")}
          ${routeViewButton("todas", "Todas")}
        </div>
        <div class="route-summary-grid" id="route-summary">
          ${summaryCard("Entregas", "...")}
          ${summaryCard("Atrasadas", "...")}
          ${summaryCard("Litros", "...")}
          ${summaryCard("Valor", "...")}
        </div>
      </section>

      <section class="resource-layout">
        <div class="panel list-panel">
          <h2 class="panel-title" id="route-date-label">Entregas</h2>
          <div class="list" id="route-list">
            <div class="empty-state">Carregando rota...</div>
          </div>
        </div>

        <div class="detail-column" id="route-detail">
          <section class="panel">
            <h2 class="panel-title">Detalhes</h2>
            <div class="empty-state">Selecione uma entrega.</div>
          </section>
        </div>
      </section>
    </section>
  `;

  renderConnectionStatus();
}

function bindShellEvents() {
  document.querySelector("#route-date")?.addEventListener("change", async (event) => {
    routeState.routeDate = event.target.value || toInputDate(new Date());
    routeState.currentPage = 1;
    await loadRoute();
  });

  document.querySelector("#route-driver-filter")?.addEventListener("change", (event) => {
    routeState.motoristaFilter = event.target.value;
    routeState.currentPage = 1;
    ensureSelectedRouteItemVisible();
    renderRouteSummary();
    renderRouteList();
    renderSelectedRouteItem();
  });

  document.querySelectorAll("[data-route-view]").forEach((button) => {
    button.addEventListener("click", () => {
      routeState.statusView = button.dataset.routeView;
      routeState.currentPage = 1;
      document.querySelectorAll("[data-route-view]").forEach((tab) => {
        const isActive = tab.dataset.routeView === routeState.statusView;
        tab.classList.toggle("active", isActive);
        tab.setAttribute("aria-selected", String(isActive));
      });
      ensureSelectedRouteItemVisible();
      renderRouteSummary();
      renderRouteList();
      renderSelectedRouteItem();
    });
  });

  document.querySelector("#previous-route-date")?.addEventListener("click", async () => {
    moveDate(-1);
    document.querySelector("#route-date").value = routeState.routeDate;
    await loadRoute();
  });

  document.querySelector("#today-route-date")?.addEventListener("click", async () => {
    routeState.routeDate = toInputDate(new Date());
    document.querySelector("#route-date").value = routeState.routeDate;
    await loadRoute();
  });

  document.querySelector("#next-route-date")?.addEventListener("click", async () => {
    moveDate(1);
    document.querySelector("#route-date").value = routeState.routeDate;
    await loadRoute();
  });
}

async function loadClientes() {
  const profile = getCurrentProfile();
  const { data, error } = await supabaseClient
    .from("clientes")
    .select("id, nome, telefone")
    .eq("empresa_id", profile.empresa_id)
    .order("nome", { ascending: true });

  if (error) {
    routeState.clientes = [];
    showToast(error.message || "Nao foi possivel carregar clientes.");
    return;
  }

  routeState.clientes = data || [];
}

async function loadLocais() {
  const profile = getCurrentProfile();
  const { data, error } = await supabaseClient
    .from("locais_entrega")
    .select("id, cliente_id, nome, endereco, latitude, longitude, ponto_referencia, informacoes_acesso")
    .eq("empresa_id", profile.empresa_id)
    .order("created_at", { ascending: true });

  if (error) {
    routeState.locais = [];
    showToast(error.message || "Nao foi possivel carregar locais.");
    return;
  }

  routeState.locais = data || [];
}

async function loadCaminhoes() {
  const profile = getCurrentProfile();
  const { data, error } = await supabaseClient
    .from("caminhoes")
    .select("id, nome, placa, capacidade_litros, ativo")
    .eq("empresa_id", profile.empresa_id)
    .order("nome", { ascending: true });

  if (error) {
    routeState.caminhoes = [];
    showToast(error.message || "Nao foi possivel carregar caminhoes.");
    return;
  }

  routeState.caminhoes = data || [];
}

async function loadMotoristas() {
  const profile = getCurrentProfile();
  const { data, error } = await supabaseClient
    .from("perfis")
    .select("id, nome, funcao, ativo")
    .eq("empresa_id", profile.empresa_id)
    .eq("funcao", "motorista")
    .eq("ativo", true)
    .order("nome", { ascending: true });

  if (error) {
    routeState.motoristas = [];
    showToast(error.message || "Nao foi possivel carregar motoristas.");
    return;
  }

  routeState.motoristas = filterByEmployeeScope(data || [], routeState.visibleEmployeeIds, "id");
}

async function loadPedidos() {
  const profile = getCurrentProfile();
  const { data, error } = await supabaseClient
    .from("pedidos")
    .select("id, cliente_id, local_entrega_id, quantidade_solicitada_litros, data_hora_solicitada, valor_total, forma_pagamento, prioridade, observacoes, status")
    .eq("empresa_id", profile.empresa_id)
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    routeState.pedidos = [];
    showToast(error.message || "Nao foi possivel carregar pedidos.");
    return;
  }

  routeState.pedidos = data || [];
}

async function loadRoute() {
  const profile = getCurrentProfile();
  const start = parseInputDate(routeState.routeDate);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  routeState.isLoading = true;
  updateCountLabel("Carregando...");
  updateDateLabel(start);

  let query = supabaseClient
    .from("agenda_entregas")
    .select("id, pedido_id, motorista_id, caminhao_id, data_inicio, data_fim, ordem, observacoes")
    .eq("empresa_id", profile.empresa_id)
    .gte("data_inicio", start.toISOString())
    .lt("data_inicio", end.toISOString())
    .order("ordem", { ascending: true })
    .order("data_inicio", { ascending: true });

  query = applyEmployeeScope(query, "motorista_id", routeState.visibleEmployeeIds);

  const { data, error } = await query;
  routeState.isLoading = false;

  if (error) {
    showToast(error.message || "Nao foi possivel carregar a rota.");
    document.querySelector("#route-list").innerHTML = `<div class="empty-state">Erro ao carregar rota.</div>`;
    updateCountLabel("Erro");
    return;
  }

  routeState.agenda = data || [];
  await loadDeliveriesForRoute();

  if (!routeState.selectedScheduleId || !routeState.agenda.some((item) => item.id === routeState.selectedScheduleId)) {
    routeState.selectedScheduleId = routeState.agenda[0]?.id || null;
  }

  ensureSelectedRouteItemVisible();

  renderRouteList();
  renderSelectedRouteItem();
}

async function loadDeliveriesForRoute() {
  const profile = getCurrentProfile();
  const orderIds = [...new Set(routeState.agenda.map((item) => item.pedido_id).filter(Boolean))];

  if (!orderIds.length) {
    routeState.entregas = [];
    return;
  }

  const { data, error } = await supabaseClient
    .from("entregas")
    .select("id, numero_entrega, pedido_id, horario_chegada, horario_saida, quantidade_entregue_litros, valor_recebido, foto_path, assinatura_path, status")
    .eq("empresa_id", profile.empresa_id)
    .in("pedido_id", orderIds);

  if (error) {
    routeState.entregas = [];
    showToast(error.message || "Nao foi possivel carregar os anexos das entregas.");
    return;
  }

  routeState.entregas = data || [];
}

function renderRouteList() {
  const list = document.querySelector("#route-list");
  if (!list) {
    return;
  }

  const items = getFilteredRouteItems();
  const nextItem = getNextPendingRouteItem();
  routeState.currentPage = normalizePage(routeState.currentPage, items.length);
  const pageItems = getPageItems(items, routeState.currentPage);
  updateCountLabel(`${items.length} entrega${items.length === 1 ? "" : "s"}`);
  renderRouteSummary();

  if (routeState.isLoading) {
    list.innerHTML = `<div class="empty-state">Carregando rota...</div>`;
    return;
  }

  if (!items.length) {
    list.innerHTML = `<div class="empty-state">Nenhuma entrega agendada para esta data.</div>`;
    return;
  }

  list.innerHTML = pageItems
    .map((item) => {
      const pedido = getPedido(item.pedido_id);
      const cliente = getCliente(pedido?.cliente_id);
      const local = getLocal(pedido?.local_entrega_id);
      const isNext = item.id === nextItem?.id;
      const isLate = isRouteItemLate(item, pedido);
      return `
        <button class="list-item list-button ${item.id === routeState.selectedScheduleId ? "selected" : ""} ${isNext ? "next-route-item" : ""} ${isLate ? "late-route-item" : ""}" type="button" data-route-id="${item.id}">
          <span class="item-main">
            <strong>${String(item.ordem || 1).padStart(2, "0")} · ${formatTime(item.data_inicio)} · ${escapeHtml(cliente?.nome || "Cliente")}</strong>
            ${isNext ? `<span class="next-route-label">Proxima entrega</span>` : ""}
            ${isLate ? `<span class="late-route-label">Atrasada</span>` : ""}
            <span>${formatLiters(pedido?.quantidade_solicitada_litros)} · ${formatCurrency(pedido?.valor_total)}</span>
            <span>${escapeHtml(local?.endereco || "Local nao encontrado")}</span>
          </span>
          <span class="status-pill ${getStatusClass(pedido?.status)}">${formatOrderStatus(pedido?.status)}</span>
        </button>
      `;
    })
    .join("") + renderPagination(items.length, routeState.currentPage);

  list.querySelectorAll("[data-route-id]").forEach((button) => {
    button.addEventListener("click", () => {
      routeState.selectedScheduleId = button.dataset.routeId;
      renderRouteList();
      renderSelectedRouteItem();
    });
  });

  bindPagination(list, (page) => {
    routeState.currentPage = page;
    renderRouteList();
  });
}

function renderSelectedRouteItem() {
  const detail = document.querySelector("#route-detail");
  if (!detail) {
    return;
  }

  const item = getSelectedRouteItem();
  if (!item) {
    detail.innerHTML = `
      <section class="panel">
        <h2 class="panel-title">Detalhes</h2>
        <div class="empty-state">Selecione uma entrega.</div>
      </section>
    `;
    return;
  }

  const pedido = getPedido(item.pedido_id);
  const cliente = getCliente(pedido?.cliente_id);
  const local = getLocal(pedido?.local_entrega_id);
  const truck = getTruck(item.caminhao_id);
  const driverName = getDriverName(item.motorista_id);
  const delivery = getDeliveryByOrderId(item.pedido_id);
  const isLate = isRouteItemLate(item, pedido);

  detail.innerHTML = `
    <section class="panel">
      <div class="panel-heading">
        <div>
          <h2 class="panel-title">${escapeHtml(cliente?.nome || "Entrega")}</h2>
          <p class="field-hint">Ordem ${item.ordem || 1} · ${formatDateTime(item.data_inicio)}</p>
        </div>
        <span class="status-pill ${getStatusClass(pedido?.status)}">${formatOrderStatus(pedido?.status)}</span>
      </div>

      ${isLate ? `<div class="alert-item route-file-alert">Entrega atrasada em relacao ao horario agendado.</div>` : ""}
      ${buildDeliveryFileNotice(pedido, delivery)}
      ${buildCompletedDeliverySummary(pedido, delivery)}

      <dl class="details-list">
        <div><dt>Telefone</dt><dd>${escapeHtml(cliente?.telefone || "-")}</dd></div>
        <div><dt>Endereco</dt><dd>${escapeHtml(local?.endereco || "-")}</dd></div>
        <div><dt>Referencia</dt><dd>${escapeHtml(local?.ponto_referencia || "-")}</dd></div>
        <div><dt>Acesso</dt><dd>${escapeHtml(local?.informacoes_acesso || "-")}</dd></div>
        <div><dt>Quantidade</dt><dd>${formatLiters(pedido?.quantidade_solicitada_litros)}</dd></div>
        <div><dt>Valor</dt><dd>${formatCurrency(pedido?.valor_total)}</dd></div>
        <div><dt>Pagamento</dt><dd>${formatPaymentMethod(pedido?.forma_pagamento)}</dd></div>
        <div><dt>Caminhao</dt><dd>${escapeHtml(truck ? `${truck.nome} · ${truck.placa}` : "-")}</dd></div>
        <div><dt>Motorista</dt><dd>${escapeHtml(driverName || "-")}</dd></div>
        <div><dt>Observacoes do pedido</dt><dd>${escapeHtml(pedido?.observacoes || "-")}</dd></div>
        <div><dt>Observacoes da agenda</dt><dd>${escapeHtml(item.observacoes || "-")}</dd></div>
      </dl>

      <div class="button-row">
        ${buildPhoneLink(cliente?.telefone)}
        ${buildGoogleMapsLink(local?.latitude, local?.longitude, local?.endereco)}
        ${buildWazeLink(local?.latitude, local?.longitude, local?.endereco)}
        ${buildWhatsAppLink(cliente?.telefone, cliente?.nome, item)}
      </div>

      <div class="route-actions">
        ${buildStatusActions(item, pedido)}
      </div>
    </section>

    ${delivery ? `
      <section class="panel">
        <div class="panel-heading">
          <div>
            <h2 class="panel-title">Historico da entrega</h2>
            <p class="field-hint">Status, reservatorios, pagamentos, recibos e alteracoes registradas.</p>
          </div>
        </div>
        <div id="delivery-history" class="empty-state">Carregando historico...</div>
      </section>
    ` : ""}
  `;

  document.querySelectorAll("[data-next-status]").forEach((button) => {
    button.addEventListener("click", async () => {
      await updateOrderStatus(pedido, button.dataset.nextStatus);
    });
  });

  document.querySelector("#delivery-register-button")?.addEventListener("click", async () => {
    await renderDeliveryForm(item);
  });

  document.querySelector("#delivery-edit-button")?.addEventListener("click", async () => {
    await renderDeliveryForm(item);
  });

  document.querySelector("#arrival-button")?.addEventListener("click", async () => {
    await markArrival(item, pedido);
  });

  if (delivery) {
    renderDeliveryTimeline(delivery.id, item.id);
  }
}

async function renderDeliveryTimeline(deliveryId, scheduleId) {
  const container = document.querySelector("#delivery-history");
  if (!container) {
    return;
  }

  const events = await loadDeliveryHistory(deliveryId, {
    clientes: routeState.clientes,
    caminhoes: routeState.caminhoes,
    motoristas: routeState.motoristas
  });

  if (routeState.selectedScheduleId !== scheduleId) {
    return;
  }

  container.className = "";
  container.innerHTML = renderTimeline(events, "Nenhum historico encontrado para esta entrega.");
}

function buildStatusActions(item, pedido) {
  if (!canOperateRouteItem(item)) {
    return `<div class="empty-state">Seu usuario pode visualizar esta entrega, mas nao pode alterar o status.</div>`;
  }

  if (!pedido || pedido.status === "cancelado") {
    return `<div class="empty-state">Pedido sem acao de rota disponivel.</div>`;
  }

  if (pedido.status === "concluido") {
    return `
      <button class="secondary-button" type="button" id="delivery-edit-button">Ver ou editar entrega</button>
      <div id="delivery-form-container"></div>
    `;
  }

  if (pedido.status === "em_entrega") {
    return `
      <button class="button" type="button" id="delivery-register-button">Registrar entrega</button>
      <div id="delivery-form-container"></div>
    `;
  }

  if (pedido.status === "em_rota") {
    return `<button class="button" type="button" id="arrival-button">Marcar chegada no local</button>`;
  }

  return `<button class="button" type="button" data-next-status="em_rota">Sair para rota</button>`;
}

async function markArrival(item, pedido) {
  if (!pedido?.id || !canOperateRouteItem(item)) {
    showToast("Seu usuario nao possui permissao para marcar chegada.");
    return;
  }

  if (!isAllowedStatusTransition(pedido.status, "em_entrega")) {
    showToast("Esta entrega nao pode ser marcada como chegada neste status.");
    return;
  }

  const profile = getCurrentProfile();
  const previousStatus = pedido.status;
  const delivery = getDeliveryByOrderId(item.pedido_id);
  const arrivalTime = new Date().toISOString();
  const deliveryPayload = {
    empresa_id: profile.empresa_id,
    pedido_id: item.pedido_id,
    agenda_id: item.id,
    cliente_id: pedido.cliente_id,
    local_entrega_id: pedido.local_entrega_id,
    motorista_id: item.motorista_id,
    caminhao_id: item.caminhao_id,
    horario_chegada: delivery?.horario_chegada || arrivalTime,
    status: "em_entrega",
    updated_by: profile.id,
    created_by: profile.id
  };

  if (!navigator.onLine) {
    const deliveryId = delivery?.id || crypto.randomUUID();
    enqueueSupabaseMutation({
      table: "entregas",
      operation: "upsert",
      payload: delivery?.id ? deliveryPayload : { ...deliveryPayload, id: deliveryId },
      options: { onConflict: "pedido_id" },
      label: "Chegada registrada"
    });
    enqueueSupabaseMutation({
      table: "pedidos",
      operation: "update",
      payload: { status: "em_entrega" },
      match: { id: item.pedido_id },
      label: "Pedido em entrega"
    });

    pedido.status = "em_entrega";
    upsertDeliverySummary({
      ...delivery,
      id: deliveryId,
      pedido_id: item.pedido_id,
      horario_chegada: deliveryPayload.horario_chegada,
      status: "em_entrega"
    });
    showToast("Chegada salva offline. Sincronize quando a internet voltar.");
    renderRouteSummary();
    renderRouteList();
    renderSelectedRouteItem();
    return;
  }

  const { data: savedDelivery, error: deliveryError } = await supabaseClient
    .from("entregas")
    .upsert(deliveryPayload, { onConflict: "pedido_id" })
    .select("id, numero_entrega, pedido_id, horario_chegada, horario_saida, quantidade_entregue_litros, valor_recebido, foto_path, assinatura_path, status")
    .single();

  if (deliveryError) {
    showToast(deliveryError.message || "Nao foi possivel registrar a chegada.");
    return;
  }

  const { error: orderError } = await supabaseClient
    .from("pedidos")
    .update({ status: "em_entrega" })
    .eq("id", item.pedido_id);

  if (orderError) {
    showToast("Chegada salva, mas o pedido nao foi marcado como em entrega.");
    return;
  }

  pedido.status = "em_entrega";
  upsertDeliverySummary(savedDelivery);
  await recordStatusHistory({
    entidadeTipo: "pedido",
    entidadeId: pedido.id,
    statusAnterior: previousStatus,
    statusNovo: "em_entrega",
    observacao: "Chegada marcada pela rota do motorista."
  });
  await recordStatusHistory({
    entidadeTipo: "entrega",
    entidadeId: savedDelivery.id,
    statusAnterior: delivery?.status || previousStatus,
    statusNovo: "em_entrega",
    observacao: "Horario de chegada registrado pela rota."
  });
  showToast("Chegada registrada.");
  renderRouteSummary();
  renderRouteList();
  renderSelectedRouteItem();
}

async function updateOrderStatus(pedido, nextStatus) {
  if (!pedido?.id) {
    return;
  }

  const previousStatus = pedido.status;
  const item = routeState.agenda.find((agendaItem) => agendaItem.pedido_id === pedido.id);
  if (!canOperateRouteItem(item)) {
    showToast("Seu usuario nao possui permissao para alterar esta entrega.");
    return;
  }

  if (!isAllowedStatusTransition(pedido.status, nextStatus)) {
    showToast("Transicao de status invalida para esta entrega.");
    return;
  }

  const { error } = await supabaseClient
    .from("pedidos")
    .update({ status: nextStatus })
    .eq("id", pedido.id);

  if (error) {
    showToast(error.message || "Nao foi possivel atualizar o status.");
    return;
  }

  pedido.status = nextStatus;
  await recordStatusHistory({
    entidadeTipo: "pedido",
    entidadeId: pedido.id,
    statusAnterior: previousStatus,
    statusNovo: nextStatus,
    observacao: "Status alterado pela rota do motorista."
  });
  showToast(nextStatus === "em_rota" ? "Entrega marcada como em rota." : "Entrega marcada como em entrega.");
  renderRouteList();
  renderSelectedRouteItem();
}

async function renderDeliveryForm(item) {
  if (!canOperateRouteItem(item)) {
    showToast("Seu usuario nao possui permissao para registrar esta entrega.");
    return;
  }

  const container = document.querySelector("#delivery-form-container");
  if (!container) {
    return;
  }

  const pedido = getPedido(item.pedido_id);
  const existingDelivery = await loadDelivery(item.pedido_id);
  const reservoirs = existingDelivery ? await loadDeliveryReservoirs(existingDelivery.id) : [];
  const assetUrls = await loadDeliveryAssetUrls(existingDelivery);
  const now = new Date().toISOString();
  const isCompletedDelivery = getPedido(item.pedido_id)?.status === "concluido";

  routeState.activeDeliveryFormId = item.id;
  routeState.signatureHasDrawing = false;
  routeState.reservoirCount = Math.max(4, reservoirs.length || 0);

  container.innerHTML = `
    <section class="nested-panel delivery-form-panel">
      <div class="panel-heading">
        <h3>${isCompletedDelivery ? "Editar entrega" : "Registro da entrega"}</h3>
        <button class="ghost-button compact-button" type="button" id="cancel-delivery-form">Cancelar</button>
      </div>
      <form class="form" id="delivery-form">
        <div class="form-grid">
          ${inputField("horario_chegada", "Horario de chegada", toDateTimeLocal(existingDelivery?.horario_chegada || now), "datetime-local")}
          ${inputField("horario_saida", "Horario de saida", toDateTimeLocal(existingDelivery?.horario_saida), "datetime-local")}
          ${inputField("quilometragem_chegada", "Km de chegada", existingDelivery?.quilometragem_chegada, "number", false, "0.1")}
          ${inputField("quilometragem_saida", "Km de saida", existingDelivery?.quilometragem_saida, "number", false, "0.1")}
          ${inputField("quantidade_entregue_litros", "Litros entregues", existingDelivery?.quantidade_entregue_litros || pedido?.quantidade_solicitada_litros || 0, "number", true, "1")}
          ${inputField("nome_recebedor", "Nome de quem recebeu", existingDelivery?.nome_recebedor)}
          ${selectField("forma_pagamento", "Forma de pagamento", existingDelivery?.forma_pagamento || pedido?.forma_pagamento || "", getPaymentOptions(existingDelivery?.forma_pagamento || pedido?.forma_pagamento))}
          ${inputField("valor_recebido", "Valor recebido", existingDelivery?.valor_recebido ?? pedido?.valor_total ?? 0, "number", true, "0.01")}
        </div>

        <label class="check-control">
          <input id="entrega_parcial" name="entrega_parcial" type="checkbox" ${existingDelivery?.entrega_parcial ? "checked" : ""}>
          Entrega parcial
        </label>
        <p class="field-hint" id="partial-delivery-hint"></p>

        ${textareaField("observacoes", "Observacoes", existingDelivery?.observacoes)}

        <section class="nested-panel">
          <h3>Reservatorios abastecidos</h3>
          <div class="reservoir-grid" id="reservoir-grid">
            ${renderReservoirFields(reservoirs)}
          </div>
          <div class="reservoir-summary" id="reservoir-summary">Informe os litros abastecidos em cada reservatorio.</div>
          <button class="ghost-button compact-button" id="add-reservoir-button" type="button">Adicionar reservatorio</button>
        </section>

        <section class="nested-panel">
          <h3>Foto e assinatura</h3>
          ${buildExistingAttachmentPreview(existingDelivery, assetUrls)}
          <div class="form-grid">
            <div class="field">
              <label for="foto_entrega">Foto da entrega</label>
              <input id="foto_entrega" name="foto_entrega" type="file" accept="image/jpeg,image/png,image/webp" capture="environment">
              <p class="field-hint">${existingDelivery?.foto_path ? "Ja existe foto salva. Envie outra para substituir." : "Opcional."}</p>
            </div>
          </div>
          <div class="field">
            <label for="signature-canvas">Assinatura opcional</label>
            <canvas class="signature-pad" id="signature-canvas" width="720" height="240"></canvas>
            <button class="ghost-button compact-button" id="clear-signature-button" type="button">Limpar assinatura</button>
            <p class="field-hint">${existingDelivery?.assinatura_path ? "Ja existe assinatura salva. Desenhe outra para substituir." : "Assinatura opcional."}</p>
          </div>
        </section>

        <button class="button" type="submit">${isCompletedDelivery ? "Salvar alteracoes" : "Concluir entrega"}</button>
      </form>
      <div id="delivery-review-container"></div>
    </section>
  `;

  document.querySelector("#cancel-delivery-form")?.addEventListener("click", () => {
    routeState.activeDeliveryFormId = null;
    container.innerHTML = "";
  });

  setupSignaturePad();
  bindDeliveryFormControls(pedido, reservoirs);

  document.querySelector("#delivery-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    if (!validateDeliveryFormData(formData, pedido, existingDelivery)) {
      return;
    }
    renderDeliveryReview(item, formData, existingDelivery, reservoirs);
  });
}

async function loadDeliveryAssetUrls(delivery) {
  if (!delivery) {
    return {};
  }

  const [photoUrl, signatureUrl] = await Promise.all([
    getSignedStorageUrl("fotos-entregas", delivery.foto_path),
    getSignedStorageUrl("assinaturas", delivery.assinatura_path)
  ]);

  return { photoUrl, signatureUrl };
}

async function getSignedStorageUrl(bucket, path) {
  if (!path) {
    return "";
  }

  const { data, error } = await supabaseClient.storage
    .from(bucket)
    .createSignedUrl(path, 60 * 60);

  if (error) {
    showToast(error.message || "Nao foi possivel carregar um anexo.");
    return "";
  }

  return data?.signedUrl || "";
}

function buildExistingAttachmentPreview(delivery, assetUrls) {
  if (!delivery?.foto_path && !delivery?.assinatura_path) {
    return `<div class="empty-state compact-empty">Nenhum anexo salvo nesta entrega.</div>`;
  }

  return `
    <div class="attachment-preview-grid">
      ${delivery.foto_path ? buildAttachmentPreview("Foto salva", assetUrls.photoUrl, "Abrir foto") : buildMissingAttachment("Foto nao enviada")}
      ${delivery.assinatura_path ? buildAttachmentPreview("Assinatura salva", assetUrls.signatureUrl, "Abrir assinatura") : buildMissingAttachment("Assinatura nao enviada")}
    </div>
  `;
}

function buildAttachmentPreview(label, url, actionLabel) {
  if (!url) {
    return `
      <div class="attachment-preview">
        <span>${escapeHtml(label)}</span>
        <small>Arquivo salvo, mas sem link temporario no momento.</small>
      </div>
    `;
  }

  return `
    <a class="attachment-preview" href="${escapeAttribute(url)}" target="_blank" rel="noopener">
      <img src="${escapeAttribute(url)}" alt="${escapeAttribute(label)}">
      <span>${escapeHtml(label)}</span>
      <small>${escapeHtml(actionLabel)}</small>
    </a>
  `;
}

function buildMissingAttachment(label) {
  return `
    <div class="attachment-preview attachment-preview-empty">
      <span>${escapeHtml(label)}</span>
      <small>Opcional</small>
    </div>
  `;
}

function bindDeliveryFormControls(pedido, reservoirs) {
  const form = document.querySelector("#delivery-form");
  const reservoirGrid = document.querySelector("#reservoir-grid");
  const addButton = document.querySelector("#add-reservoir-button");

  if (!form || !reservoirGrid) {
    return;
  }

  const update = () => updateDeliveryControlSummary(pedido);

  form.querySelector("#quantidade_entregue_litros")?.addEventListener("input", update);
  form.querySelector("#entrega_parcial")?.addEventListener("change", update);
  reservoirGrid.addEventListener("input", update);

  addButton?.addEventListener("click", () => {
    if (routeState.reservoirCount >= 8) {
      showToast("Limite de 8 reservatorios por entrega.");
      return;
    }

    const index = routeState.reservoirCount;
    routeState.reservoirCount += 1;
    reservoirGrid.insertAdjacentHTML("beforeend", reservoirFields(index, reservoirs[index]));
    update();
  });

  update();
}

function updateDeliveryControlSummary(pedido) {
  const form = document.querySelector("#delivery-form");
  const summary = document.querySelector("#reservoir-summary");
  const partialHint = document.querySelector("#partial-delivery-hint");

  if (!form || !summary) {
    return;
  }

  const formData = new FormData(form);
  const delivered = Number(formData.get("quantidade_entregue_litros") || 0);
  const requested = Number(pedido?.quantidade_solicitada_litros || 0);
  const reservoirRows = buildReservoirRows("preview", formData, []).filter(hasReservoirContent);
  const reservoirTotal = reservoirRows.reduce((total, row) => total + Number(row.quantidade_entregue_litros || 0), 0);
  const missing = delivered - reservoirTotal;
  const partialInput = form.querySelector("#entrega_parcial");

  if (partialInput && requested > 0 && delivered > 0 && delivered < requested) {
    partialInput.checked = true;
  }

  summary.classList.toggle("warning", reservoirTotal > delivered);
  summary.textContent = buildReservoirSummaryText(reservoirRows.length, reservoirTotal, delivered, missing);

  if (partialHint) {
    partialHint.textContent = buildPartialHint(delivered, requested, partialInput?.checked);
  }
}

function buildReservoirSummaryText(count, reservoirTotal, delivered, missing) {
  if (!count) {
    return "Nenhum reservatorio informado. Voce pode salvar a entrega sem detalhar os reservatorios.";
  }

  if (reservoirTotal > delivered) {
    return `Reservatorios somam ${formatLiters(reservoirTotal)}, acima dos ${formatLiters(delivered)} entregues.`;
  }

  if (missing > 0) {
    return `${count} reservatorio${count === 1 ? "" : "s"} · ${formatLiters(reservoirTotal)} distribuidos · ${formatLiters(missing)} sem detalhar.`;
  }

  return `${count} reservatorio${count === 1 ? "" : "s"} · ${formatLiters(reservoirTotal)} distribuidos.`;
}

function buildPartialHint(delivered, requested, isPartial) {
  if (!requested || !delivered) {
    return "";
  }

  if (delivered < requested) {
    return `Quantidade abaixo do solicitado (${formatLiters(requested)}). Entrega parcial marcada automaticamente.`;
  }

  if (isPartial) {
    return "Entrega parcial marcada mesmo com quantidade igual ou maior que a solicitada.";
  }

  return "Quantidade cobre o solicitado.";
}

function validateDeliveryFormData(formData, pedido, existingDelivery = null) {
  const preferences = getCompanyPreferences();
  const delivered = positiveInteger(formData, "quantidade_entregue_litros", "Informe a quantidade entregue.");
  const received = nonNegativeNumber(formData, "valor_recebido", "Informe um valor recebido valido.");
  const requested = Number(pedido?.quantidade_solicitada_litros || 0);

  if (!delivered || received === null) {
    return false;
  }

  const arrival = optionalDateTime(formData, "horario_chegada");
  const departure = optionalDateTime(formData, "horario_saida");
  if (departure && arrival && new Date(departure) < new Date(arrival)) {
    showToast("A saida nao pode ser anterior a chegada.");
    return false;
  }

  const kmArrival = optionalNumber(formData, "quilometragem_chegada");
  const kmDeparture = optionalNumber(formData, "quilometragem_saida");
  if (kmArrival !== null && kmDeparture !== null && kmDeparture < kmArrival) {
    showToast("A quilometragem de saida nao pode ser menor que a de chegada.");
    return false;
  }

  if (requested > 0 && delivered < requested && formData.get("entrega_parcial") !== "on") {
    showToast("Marque entrega parcial quando entregar menos que o solicitado.");
    return false;
  }

  if (!preferences.permitir_entrega_parcial && requested > 0 && delivered < requested) {
    showToast("A empresa nao permite entrega parcial nas preferencias.");
    return false;
  }

  const photo = formData.get("foto_entrega");
  if (preferences.exigir_foto_entrega && !existingDelivery?.foto_path && !(photo instanceof File && photo.size > 0)) {
    showToast("Foto da entrega e obrigatoria pelas preferencias da empresa.");
    return false;
  }

  if (preferences.exigir_assinatura_entrega && !existingDelivery?.assinatura_path && !routeState.signatureHasDrawing) {
    showToast("Assinatura e obrigatoria pelas preferencias da empresa.");
    return false;
  }

  const reservoirRows = buildReservoirRows("preview", formData, []).filter(hasReservoirContent);
  const reservoirTotal = reservoirRows.reduce((total, row) => total + Number(row.quantidade_entregue_litros || 0), 0);
  if (reservoirTotal > delivered) {
    showToast("A soma dos reservatorios nao pode passar dos litros entregues.");
    return false;
  }

  const overCapacity = reservoirRows.find((row) =>
    row.capacidade_litros !== null && Number(row.quantidade_entregue_litros || 0) > Number(row.capacidade_litros)
  );
  if (overCapacity) {
    showToast("Um reservatorio recebeu mais litros que a capacidade informada.");
    return false;
  }

  return true;
}

function renderDeliveryReview(item, formData, existingDelivery, existingReservoirs) {
  const container = document.querySelector("#delivery-review-container");
  if (!container) {
    return;
  }

  const pedido = getPedido(item.pedido_id);
  const cliente = getCliente(pedido?.cliente_id);
  const local = getLocal(pedido?.local_entrega_id);
  const reservoirRows = buildReservoirRows("preview", formData, []).filter(hasReservoirContent);
  const photo = formData.get("foto_entrega");
  const hasNewPhoto = photo instanceof File && photo.size > 0;
  const attachments = [
    hasNewPhoto ? `Nova foto: ${photo.name || "imagem selecionada"}` : existingDelivery?.foto_path ? "Foto salva sera mantida" : "Sem foto",
    routeState.signatureHasDrawing ? "Nova assinatura desenhada" : existingDelivery?.assinatura_path ? "Assinatura salva sera mantida" : "Sem assinatura"
  ];

  container.innerHTML = `
    <section class="nested-panel delivery-review-panel">
      <div class="panel-heading">
        <h3>Revisar antes de salvar</h3>
        <span class="status-pill info">Conferencia</span>
      </div>
      <dl class="details-list">
        <div><dt>Cliente</dt><dd>${escapeHtml(cliente?.nome || "-")}</dd></div>
        <div><dt>Endereco</dt><dd>${escapeHtml(local?.endereco || "-")}</dd></div>
        <div><dt>Chegada</dt><dd>${formatDateTime(optionalDateTime(formData, "horario_chegada"))}</dd></div>
        <div><dt>Saida</dt><dd>${formatDateTime(optionalDateTime(formData, "horario_saida"))}</dd></div>
        <div><dt>Litros entregues</dt><dd>${formatLiters(formData.get("quantidade_entregue_litros"))}</dd></div>
        <div><dt>Entrega parcial</dt><dd>${formData.get("entrega_parcial") === "on" ? "Sim" : "Nao"}</dd></div>
        <div><dt>Recebedor</dt><dd>${escapeHtml(formData.get("nome_recebedor") || "-")}</dd></div>
        <div><dt>Pagamento</dt><dd>${formatPaymentMethod(formData.get("forma_pagamento"))} · ${formatCurrency(formData.get("valor_recebido"))}</dd></div>
        <div><dt>Anexos</dt><dd>${escapeHtml(attachments.join(" · "))}</dd></div>
      </dl>
      ${buildReservoirReview(reservoirRows)}
      <div class="button-row">
        <button class="ghost-button" type="button" id="edit-delivery-review">Voltar para editar</button>
        <button class="button" type="button" id="confirm-delivery-save">Confirmar e salvar</button>
      </div>
    </section>
  `;

  container.scrollIntoView({ behavior: "smooth", block: "start" });

  document.querySelector("#edit-delivery-review")?.addEventListener("click", () => {
    container.innerHTML = "";
  });

  document.querySelector("#confirm-delivery-save")?.addEventListener("click", async (event) => {
    event.currentTarget.disabled = true;
    await saveDelivery(item, formData, existingDelivery, existingReservoirs);
  });
}

function buildReservoirReview(rows) {
  const visibleRows = rows.filter(hasReservoirContent);
  if (!visibleRows.length) {
    return `<div class="empty-state compact-empty">Nenhum reservatorio detalhado.</div>`;
  }

  return `
    <div class="delivery-review-list">
      ${visibleRows.map((row, index) => `
        <div class="delivery-review-item">
          <strong>${escapeHtml(row.descricao || `Reservatorio ${index + 1}`)}</strong>
          <span>${formatLiters(row.quantidade_entregue_litros)} entregues${row.capacidade_litros !== null ? ` · capacidade ${formatLiters(row.capacidade_litros)}` : ""}</span>
          ${row.observacoes ? `<small>${escapeHtml(row.observacoes)}</small>` : ""}
        </div>
      `).join("")}
    </div>
  `;
}

async function loadDelivery(orderId) {
  const { data, error } = await supabaseClient
    .from("entregas")
    .select("id, numero_entrega, pedido_id, horario_chegada, horario_saida, quilometragem_chegada, quilometragem_saida, quantidade_entregue_litros, entrega_parcial, nome_recebedor, forma_pagamento, valor_recebido, foto_path, assinatura_path, observacoes, status")
    .eq("pedido_id", orderId)
    .maybeSingle();

  if (error) {
    showToast(error.message || "Nao foi possivel carregar registro da entrega.");
    return null;
  }

  return data;
}

async function loadDeliveryReservoirs(deliveryId) {
  const { data, error } = await supabaseClient
    .from("reservatorios_entrega")
    .select("id, descricao, capacidade_litros, quantidade_entregue_litros, observacoes")
    .eq("entrega_id", deliveryId)
    .order("created_at", { ascending: true });

  if (error) {
    showToast(error.message || "Nao foi possivel carregar reservatorios.");
    return [];
  }

  return data || [];
}

async function saveDelivery(item, formData, existingDelivery, existingReservoirs) {
  if (!canOperateRouteItem(item)) {
    showToast("Seu usuario nao possui permissao para salvar esta entrega.");
    return;
  }

  const profile = getCurrentProfile();
  const pedido = getPedido(item.pedido_id);
  if (!validateDeliveryFormData(formData, pedido, existingDelivery)) {
    return;
  }

  const payload = {
    empresa_id: profile.empresa_id,
    pedido_id: item.pedido_id,
    agenda_id: item.id,
    cliente_id: pedido.cliente_id,
    local_entrega_id: pedido.local_entrega_id,
    motorista_id: item.motorista_id,
    caminhao_id: item.caminhao_id,
    horario_chegada: optionalDateTime(formData, "horario_chegada"),
    horario_saida: optionalDateTime(formData, "horario_saida"),
    quilometragem_chegada: optionalNumber(formData, "quilometragem_chegada"),
    quilometragem_saida: optionalNumber(formData, "quilometragem_saida"),
    quantidade_entregue_litros: positiveInteger(formData, "quantidade_entregue_litros", "Informe a quantidade entregue."),
    entrega_parcial: formData.get("entrega_parcial") === "on",
    nome_recebedor: optionalText(formData, "nome_recebedor"),
    forma_pagamento: optionalText(formData, "forma_pagamento"),
    valor_recebido: nonNegativeNumber(formData, "valor_recebido", "Informe um valor recebido valido."),
    observacoes: optionalText(formData, "observacoes"),
    status: "concluido",
    updated_by: profile.id,
    created_by: profile.id
  };

  if (!payload.quantidade_entregue_litros || payload.valor_recebido === null) {
    return;
  }

  if (payload.horario_saida && payload.horario_chegada && new Date(payload.horario_saida) < new Date(payload.horario_chegada)) {
    showToast("A saida nao pode ser anterior a chegada.");
    return;
  }

  if (
    payload.quilometragem_chegada !== null &&
    payload.quilometragem_saida !== null &&
    payload.quilometragem_saida < payload.quilometragem_chegada
  ) {
    showToast("A quilometragem de saida nao pode ser menor que a de chegada.");
    return;
  }

  if (!navigator.onLine) {
    const deliveryId = existingDelivery?.id || crypto.randomUUID();
    const offlineFileWarnings = getOfflineDeliveryFileWarnings(formData);
    enqueueSupabaseMutation({
      table: "entregas",
      operation: "upsert",
      payload: existingDelivery?.id ? payload : { ...payload, id: deliveryId },
      options: { onConflict: "pedido_id" },
      label: "Entrega registrada",
      warnings: offlineFileWarnings
    });

    buildReservoirRows(deliveryId, formData, existingReservoirs).forEach((row) => {
      const { id, ...reservoirPayload } = row;
      enqueueSupabaseMutation({
        table: "reservatorios_entrega",
        operation: id ? "update" : "insert",
        payload: reservoirPayload,
        match: id ? { id } : null,
        label: "Reservatorio registrado"
      });
    });

    enqueueSupabaseMutation({
      table: "pedidos",
      operation: "update",
      payload: { status: "concluido" },
      match: { id: item.pedido_id },
      label: "Pedido concluido"
    });

    showOfflineDeliveryFileWarnings(offlineFileWarnings);
    pedido.status = "concluido";
    upsertDeliverySummary({
      id: deliveryId,
      numero_entrega: existingDelivery?.numero_entrega,
      pedido_id: item.pedido_id,
      horario_chegada: payload.horario_chegada,
      horario_saida: payload.horario_saida,
      quantidade_entregue_litros: payload.quantidade_entregue_litros,
      valor_recebido: payload.valor_recebido,
      foto_path: existingDelivery?.foto_path || null,
      assinatura_path: existingDelivery?.assinatura_path || null,
      status: "concluido"
    });
    routeState.activeDeliveryFormId = null;
    document.querySelector("#delivery-form-container").innerHTML = "";
    ensureSelectedRouteItemVisible();
    renderRouteList();
    renderSelectedRouteItem();
    return;
  }

  const { data: delivery, error } = await supabaseClient
    .from("entregas")
    .upsert(payload, { onConflict: "pedido_id" })
    .select("id")
    .single();

  if (error) {
    showToast(error.message || "Nao foi possivel salvar a entrega.");
    return;
  }

  const fileUpdates = await uploadDeliveryFiles(delivery.id, formData);
  if (Object.keys(fileUpdates).length) {
    const { error: fileError } = await supabaseClient
      .from("entregas")
      .update(fileUpdates)
      .eq("id", delivery.id);

    if (fileError) {
      showToast("Entrega salva, mas nao foi possivel vincular todos os arquivos.");
    }
  }

  await saveReservoirs(delivery.id, formData, existingReservoirs);
  await markOrderCompleted(item.pedido_id);
  if (existingDelivery?.status !== "concluido") {
    await recordStatusHistory({
      entidadeTipo: "entrega",
      entidadeId: delivery.id,
      statusAnterior: existingDelivery?.status || "em_entrega",
      statusNovo: "concluido",
      observacao: "Entrega concluida pela rota."
    });
  }

  pedido.status = "concluido";
  showToast(existingDelivery?.status === "concluido" ? "Entrega atualizada." : "Entrega concluida.");
  routeState.activeDeliveryFormId = null;
  await loadPedidos();
  await loadDeliveriesForRoute();
  ensureSelectedRouteItemVisible();
  renderRouteList();
  renderSelectedRouteItem();
}

async function uploadDeliveryFiles(deliveryId, formData) {
  const updates = {};
  const photo = formData.get("foto_entrega");

  if (photo instanceof File && photo.size > 0) {
    const extension = getFileExtension(photo.name, photo.type);
    const path = `${getCurrentProfile().empresa_id}/entregas/${deliveryId}/foto-${Date.now()}.${extension}`;
    const { error } = await supabaseClient.storage
      .from("fotos-entregas")
      .upload(path, photo, { upsert: true, contentType: photo.type || "image/jpeg" });

    if (error) {
      showToast(error.message || "Nao foi possivel enviar a foto.");
    } else {
      updates.foto_path = path;
    }
  }

  const signatureBlob = await getSignatureBlob();
  if (signatureBlob) {
    const path = `${getCurrentProfile().empresa_id}/entregas/${deliveryId}/assinatura-${Date.now()}.png`;
    const { error } = await supabaseClient.storage
      .from("assinaturas")
      .upload(path, signatureBlob, { upsert: true, contentType: "image/png" });

    if (error) {
      showToast(error.message || "Nao foi possivel enviar a assinatura.");
    } else {
      updates.assinatura_path = path;
    }
  }

  return updates;
}

async function saveReservoirs(deliveryId, formData, existingReservoirs) {
  const rows = buildReservoirRows(deliveryId, formData, existingReservoirs);

  for (const row of rows) {
    const { id, ...payload } = row;
    const query = id
      ? supabaseClient.from("reservatorios_entrega").update(payload).eq("id", id)
      : supabaseClient.from("reservatorios_entrega").insert(payload);

    const { error } = await query;
    if (error) {
      showToast(error.message || "Nao foi possivel salvar um reservatorio.");
      return;
    }
  }
}

function buildReservoirRows(deliveryId, formData, existingReservoirs) {
  return getReservoirIndexes(formData, existingReservoirs).map((index) => ({
    id: existingReservoirs[index]?.id,
    empresa_id: getCurrentProfile().empresa_id,
    entrega_id: deliveryId,
    descricao: optionalText(formData, `reservatorio_descricao_${index}`),
    capacidade_litros: optionalInteger(formData, `reservatorio_capacidade_${index}`),
    quantidade_entregue_litros: optionalInteger(formData, `reservatorio_quantidade_${index}`) || 0,
    observacoes: optionalText(formData, `reservatorio_observacoes_${index}`)
  })).filter((row) => row.id || hasReservoirContent(row));
}

function getReservoirIndexes(formData, existingReservoirs) {
  const indexes = new Set();
  existingReservoirs.forEach((_, index) => indexes.add(index));

  for (const key of formData.keys()) {
    const match = String(key).match(/^reservatorio_(?:descricao|capacidade|quantidade|observacoes)_(\d+)$/);
    if (match) {
      indexes.add(Number(match[1]));
    }
  }

  return [...indexes].sort((a, b) => a - b);
}

function hasReservoirContent(row) {
  return Boolean(row.descricao || row.capacidade_litros !== null || Number(row.quantidade_entregue_litros || 0) > 0 || row.observacoes);
}

function getOfflineDeliveryFileWarnings(formData) {
  const warnings = [];
  const photo = formData.get("foto_entrega");
  if (photo instanceof File && photo.size > 0) {
    warnings.push("A foto nao foi salva offline. Depois da sincronizacao, reabra a entrega online para enviar a imagem.");
  }

  if (routeState.signatureHasDrawing) {
    warnings.push("A assinatura nao foi salva offline. Depois da sincronizacao, reabra a entrega online para enviar a assinatura.");
  }

  return warnings;
}

function showOfflineDeliveryFileWarnings(warnings) {
  warnings.forEach((warning) => showToast(warning));
}

async function markOrderCompleted(orderId) {
  const pedido = getPedido(orderId);
  if (pedido?.status === "concluido") {
    return;
  }

  const { error } = await supabaseClient
    .from("pedidos")
    .update({ status: "concluido" })
    .eq("id", orderId);

  if (error) {
    showToast("Entrega salva, mas o pedido nao foi marcado como concluido.");
    return;
  }

  await recordStatusHistory({
    entidadeTipo: "pedido",
    entidadeId: orderId,
    statusAnterior: pedido?.status || null,
    statusNovo: "concluido",
    observacao: "Pedido concluido no registro da entrega."
  });
}

function getFilteredRouteItems() {
  return routeState.agenda
    .filter((item) => !routeState.motoristaFilter || item.motorista_id === routeState.motoristaFilter)
    .filter((item) => matchesRouteView(getPedido(item.pedido_id)?.status))
    .sort(compareRouteItems);
}

function ensureSelectedRouteItemVisible() {
  const items = getFilteredRouteItems();
  if (!items.length) {
    routeState.selectedScheduleId = null;
    return;
  }

  if (!items.some((item) => item.id === routeState.selectedScheduleId)) {
    routeState.selectedScheduleId = items[0].id;
  }
}

function getSelectedRouteItem() {
  return routeState.agenda.find((item) => item.id === routeState.selectedScheduleId) || null;
}

function getRouteItemsForCurrentDriver() {
  return routeState.agenda
    .filter((item) => !routeState.motoristaFilter || item.motorista_id === routeState.motoristaFilter)
    .sort(compareRouteItems);
}

function getNextPendingRouteItem() {
  return getRouteItemsForCurrentDriver().filter((item) => isPendingRouteStatus(getPedido(item.pedido_id)?.status))[0] || null;
}

function matchesRouteView(status) {
  if (routeState.statusView === "concluidas") {
    return status === "concluido";
  }

  if (routeState.statusView === "todas") {
    return true;
  }

  return isPendingRouteStatus(status);
}

function isPendingRouteStatus(status) {
  return !["concluido", "cancelado"].includes(status);
}

function getDeliveryByOrderId(orderId) {
  return routeState.entregas.find((delivery) => delivery.pedido_id === orderId) || null;
}

function upsertDeliverySummary(delivery) {
  routeState.entregas = [
    ...routeState.entregas.filter((item) => item.pedido_id !== delivery.pedido_id),
    delivery
  ];
}

function isRouteItemLate(item, pedido) {
  if (!item?.data_inicio || !isPendingRouteStatus(pedido?.status)) {
    return false;
  }

  const tolerance = Number(getCompanyPreferences().alerta_atraso_minutos || 0) * 60000;
  return new Date(item.data_inicio).getTime() + tolerance < Date.now();
}

function canOperateRouteItem(item) {
  const profile = getCurrentProfile();
  if (!canOperateDeliveries(profile) || !item) {
    return false;
  }

  if (isAdmin(profile) || isSupervisor(profile)) {
    return isAdmin(profile) || employeeIdInScope(item.motorista_id, routeState.visibleEmployeeIds);
  }

  return isDriverEmployee(profile) && item.motorista_id === profile.id;
}

function isAllowedStatusTransition(currentStatus, nextStatus) {
  const allowed = {
    aguardando_confirmacao: ["em_rota"],
    confirmado: ["em_rota"],
    agendado: ["em_rota"],
    em_rota: ["em_entrega"],
    em_entrega: ["concluido"]
  };

  return allowed[currentStatus]?.includes(nextStatus) || false;
}

function getPedido(id) {
  return routeState.pedidos.find((pedido) => pedido.id === id) || null;
}

function getCliente(id) {
  return routeState.clientes.find((cliente) => cliente.id === id) || null;
}

function getLocal(id) {
  return routeState.locais.find((local) => local.id === id) || null;
}

function getTruck(id) {
  return routeState.caminhoes.find((truck) => truck.id === id) || null;
}

function getDriverName(id) {
  return routeState.motoristas.find((driver) => driver.id === id)?.nome || "";
}

function getDriverOptions(emptyLabel) {
  return [["", emptyLabel], ...routeState.motoristas.map((driver) => [driver.id, driver.nome])];
}

function getPaymentOptions(selectedValue = "") {
  const options = getActivePaymentMethodOptions();
  if (selectedValue && !options.some(([value]) => value === selectedValue)) {
    return [...options, [selectedValue, `${formatPaymentMethod(selectedValue)} (inativa)`]];
  }

  return options;
}

function compareRouteItems(a, b) {
  const orderDiff = Number(a.ordem || 0) - Number(b.ordem || 0);
  if (orderDiff !== 0) {
    return orderDiff;
  }
  return new Date(a.data_inicio) - new Date(b.data_inicio);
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

function routeViewButton(value, label) {
  const isActive = routeState.statusView === value;
  return `
    <button type="button" data-route-view="${value}" class="${isActive ? "active" : ""}" role="tab" aria-selected="${isActive}">
      ${label}
    </button>
  `;
}

function inputField(name, label, value = "", type = "text", required = false, step = "") {
  return `
    <div class="field">
      <label for="${name}">${label}</label>
      <input id="${name}" name="${name}" type="${type}" value="${escapeAttribute(value ?? "")}" ${required ? "required" : ""} ${step ? `step="${step}"` : ""}>
    </div>
  `;
}

function textareaField(name, label, value = "") {
  return `
    <div class="field">
      <label for="${name}">${label}</label>
      <textarea id="${name}" name="${name}">${escapeHtml(value || "")}</textarea>
    </div>
  `;
}

function renderReservoirFields(reservoirs = []) {
  return Array.from({ length: routeState.reservoirCount }, (_, index) => reservoirFields(index, reservoirs[index])).join("");
}

function reservoirFields(index, reservoir = {}) {
  return `
    <div class="reservoir-row">
      ${inputField(`reservatorio_descricao_${index}`, `Reservatorio ${index + 1}`, reservoir.descricao)}
      ${inputField(`reservatorio_capacidade_${index}`, "Capacidade L", reservoir.capacidade_litros, "number", false, "1")}
      ${inputField(`reservatorio_quantidade_${index}`, "Entregue L", reservoir.quantidade_entregue_litros, "number", false, "1")}
      ${inputField(`reservatorio_observacoes_${index}`, "Observacoes", reservoir.observacoes)}
    </div>
  `;
}

function setupSignaturePad() {
  const canvas = document.querySelector("#signature-canvas");
  const clearButton = document.querySelector("#clear-signature-button");
  if (!canvas) {
    return;
  }

  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "#13201e";
  context.lineWidth = 4;
  context.lineCap = "round";
  context.lineJoin = "round";

  let drawing = false;

  const getPoint = (event) => {
    const source = event.touches?.[0] || event;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (source.clientX - rect.left) * (canvas.width / rect.width),
      y: (source.clientY - rect.top) * (canvas.height / rect.height)
    };
  };

  const start = (event) => {
    event.preventDefault();
    drawing = true;
    routeState.signatureHasDrawing = true;
    const point = getPoint(event);
    context.beginPath();
    context.moveTo(point.x, point.y);
  };

  const move = (event) => {
    if (!drawing) {
      return;
    }
    event.preventDefault();
    const point = getPoint(event);
    context.lineTo(point.x, point.y);
    context.stroke();
  };

  const stop = () => {
    drawing = false;
  };

  canvas.addEventListener("mousedown", start);
  canvas.addEventListener("mousemove", move);
  canvas.addEventListener("mouseup", stop);
  canvas.addEventListener("mouseleave", stop);
  canvas.addEventListener("touchstart", start, { passive: false });
  canvas.addEventListener("touchmove", move, { passive: false });
  canvas.addEventListener("touchend", stop);

  clearButton?.addEventListener("click", () => {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    routeState.signatureHasDrawing = false;
  });
}

function buildGoogleMapsLink(latitude, longitude, address) {
  const target = latitude && longitude ? `${latitude},${longitude}` : encodeURIComponent(address || "");
  if (!target) {
    return `<span class="ghost-button compact-button disabled-link">Sem mapa</span>`;
  }
  return `<a class="ghost-button compact-button" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${target}">Google Maps</a>`;
}

function buildPhoneLink(phone) {
  const digits = onlyDigits(phone);
  if (!digits) {
    return `<span class="ghost-button compact-button disabled-link">Sem telefone</span>`;
  }

  return `<a class="ghost-button compact-button" href="tel:${digits}">Ligar</a>`;
}

function buildWazeLink(latitude, longitude, address) {
  if (latitude && longitude) {
    return `<a class="ghost-button compact-button" target="_blank" rel="noopener" href="https://waze.com/ul?ll=${latitude},${longitude}&navigate=yes">Waze</a>`;
  }

  if (address) {
    return `<a class="ghost-button compact-button" target="_blank" rel="noopener" href="https://waze.com/ul?q=${encodeURIComponent(address)}&navigate=yes">Waze</a>`;
  }

  return `<span class="ghost-button compact-button disabled-link">Sem Waze</span>`;
}

function buildWhatsAppLink(phone, name, item) {
  const pedido = getPedido(item.pedido_id);
  return buildWhatsAppAnchor(phone, "saida_entrega", {
    cliente: name || "cliente",
    quantidade: formatLiters(pedido?.quantidade_solicitada_litros),
    data: formatDateTime(item.data_inicio),
    valor: formatCurrency(pedido?.valor_total),
    numero_entrega: item.id?.slice(0, 8) || "-"
  }, "Avisar saida");
}

function renderRouteSummary() {
  const container = document.querySelector("#route-summary");
  if (!container) {
    return;
  }

  const items = getRouteItemsForCurrentDriver();
  const completed = items.filter((item) => getPedido(item.pedido_id)?.status === "concluido");
  const late = items.filter((item) => isRouteItemLate(item, getPedido(item.pedido_id)));
  const liters = items.reduce((total, item) => {
    const pedido = getPedido(item.pedido_id);
    const delivery = getDeliveryByOrderId(item.pedido_id);
    const delivered = Number(delivery?.quantidade_entregue_litros || 0);
    return total + (delivered > 0 ? delivered : Number(pedido?.quantidade_solicitada_litros || 0));
  }, 0);
  const value = items.reduce((total, item) => {
    const pedido = getPedido(item.pedido_id);
    const delivery = getDeliveryByOrderId(item.pedido_id);
    const received = Number(delivery?.valor_recebido || 0);
    return total + (received > 0 ? received : Number(pedido?.valor_total || 0));
  }, 0);

  container.innerHTML = `
    ${summaryCard("Entregas", String(items.length))}
    ${summaryCard("Concluidas", String(completed.length))}
    ${summaryCard("Atrasadas", String(late.length), late.length ? "warning" : "")}
    ${summaryCard("Litros/valor", `${formatLiters(liters)} · ${formatCurrency(value)}`)}
  `;
}

function summaryCard(label, value, modifier = "") {
  return `
    <div class="metric route-summary-card ${modifier ? `route-summary-card-${modifier}` : ""}">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </div>
  `;
}

function buildDeliveryFileNotice(pedido, delivery) {
  if (pedido?.status !== "concluido") {
    return "";
  }

  const missing = [];
  if (!delivery) {
    missing.push("registro da entrega");
  } else {
    if (!delivery.foto_path) {
      missing.push("foto");
    }
    if (!delivery.assinatura_path) {
      missing.push("assinatura");
    }
  }

  if (!missing.length) {
    return "";
  }

  return `
    <div class="alert-item route-file-alert">
      Entrega concluida sem ${formatMissingItems(missing)}. Abra o registro da entrega quando estiver online para conferir os anexos.
    </div>
  `;
}

function buildCompletedDeliverySummary(pedido, delivery) {
  if (pedido?.status !== "concluido" || !delivery) {
    return "";
  }

  const attachmentText = [
    delivery.foto_path ? "foto salva" : "sem foto",
    delivery.assinatura_path ? "assinatura salva" : "sem assinatura"
  ].join(" · ");

  return `
    <section class="nested-panel route-completed-summary">
      <div class="panel-heading compact-heading">
        <h3>Entrega concluida</h3>
        <span class="status-pill active">Registro ${delivery.numero_entrega || delivery.id?.slice(0, 8) || "-"}</span>
      </div>
      <dl class="details-list">
        <div><dt>Chegada</dt><dd>${formatDateTime(delivery.horario_chegada)}</dd></div>
        <div><dt>Saida</dt><dd>${formatDateTime(delivery.horario_saida)}</dd></div>
        <div><dt>Litros entregues</dt><dd>${formatLiters(delivery.quantidade_entregue_litros)}</dd></div>
        <div><dt>Valor recebido</dt><dd>${formatCurrency(delivery.valor_recebido)}</dd></div>
        <div><dt>Anexos</dt><dd>${escapeHtml(attachmentText)}</dd></div>
      </dl>
    </section>
  `;
}

function updateDateLabel(date) {
  const label = document.querySelector("#route-date-label");
  if (label) {
    label.textContent = `Entregas de ${formatDate(date)}`;
  }
}

function updateCountLabel(text) {
  const label = document.querySelector("#rota-count");
  if (label) {
    label.textContent = text;
  }
}

function moveDate(direction) {
  const date = parseInputDate(routeState.routeDate);
  date.setDate(date.getDate() + direction);
  routeState.routeDate = toInputDate(date);
}

function optionalText(formData, field) {
  const value = String(formData.get(field) || "").trim();
  return value || null;
}

function optionalNumber(formData, field) {
  const value = optionalText(formData, field);
  return value === null ? null : Number(value);
}

function optionalInteger(formData, field) {
  const value = optionalText(formData, field);
  return value === null ? null : Number.parseInt(value, 10);
}

function optionalDateTime(formData, field) {
  const value = optionalText(formData, field);
  return value ? new Date(value).toISOString() : null;
}

function positiveInteger(formData, field, message) {
  const value = Number.parseInt(String(formData.get(field) || ""), 10);
  if (!Number.isInteger(value) || value <= 0) {
    showToast(message);
    return null;
  }
  return value;
}

function nonNegativeNumber(formData, field, message) {
  const value = Number(String(formData.get(field) || ""));
  if (!Number.isFinite(value) || value < 0) {
    showToast(message);
    return null;
  }
  return value;
}

function parseInputDate(value) {
  const [year, month, day] = String(value || toInputDate(new Date())).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function toInputDate(date) {
  const local = new Date(date);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 10);
}

function toDateTimeLocal(value) {
  if (!value) {
    return "";
  }

  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function formatOrderStatus(status) {
  return orderStatuses.find(([value]) => value === status)?.[1] || "Status";
}

function formatPaymentMethod(method) {
  return paymentMethods.find(([value]) => value === (method || ""))?.[1] || "Nao informado";
}

function getStatusClass(status) {
  if (status === "cancelado") {
    return "inactive";
  }
  if (status === "concluido") {
    return "active";
  }
  if (status === "em_entrega") {
    return "warning";
  }
  if (status === "em_rota" || status === "agendado") {
    return "info";
  }
  return "pending";
}

function formatDate(value) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" }).format(value);
}

function formatDateTime(value) {
  if (!value) {
    return "Sem data";
  }

  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(new Date(value));
}

function formatTime(value) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatCurrency(value) {
  return Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });
}

function formatLiters(value) {
  return `${Number(value || 0).toLocaleString("pt-BR")} L`;
}

function formatMissingItems(items) {
  if (items.length <= 1) {
    return items[0] || "anexo";
  }

  return `${items.slice(0, -1).join(", ")} e ${items.at(-1)}`;
}

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

async function getSignatureBlob() {
  if (!routeState.signatureHasDrawing) {
    return null;
  }

  const canvas = document.querySelector("#signature-canvas");
  if (!canvas) {
    return null;
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

function getFileExtension(fileName, mimeType) {
  const extension = String(fileName || "").split(".").pop()?.toLowerCase();
  if (extension && ["jpg", "jpeg", "png", "webp"].includes(extension)) {
    return extension === "jpeg" ? "jpg" : extension;
  }

  const byMime = {
    "image/png": "png",
    "image/webp": "webp",
    "image/jpeg": "jpg"
  };

  return byMime[mimeType] || "jpg";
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

function renderUnavailable(message) {
  app.innerHTML = `
    <section class="panel">
      <h2 class="panel-title">Rota do motorista</h2>
      <p class="field-hint">${escapeHtml(message)}</p>
    </section>
  `;
}
