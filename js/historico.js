import { getCurrentProfile } from "./state.js";
import { supabaseClient } from "./supabase.js";

const HISTORY_LIMIT = 30;

export async function loadClientHistory(clienteId) {
  const profile = getCurrentProfile();
  const [pedidos, entregas, pagamentos] = await Promise.all([
    safeQuery(supabaseClient
      .from("pedidos")
      .select("id, quantidade_solicitada_litros, valor_total, status, data_hora_solicitada, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("cliente_id", clienteId)
      .order("created_at", { ascending: false })
      .limit(40)),
    safeQuery(supabaseClient
      .from("entregas")
      .select("id, numero_entrega, pedido_id, quantidade_entregue_litros, valor_recebido, status, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("cliente_id", clienteId)
      .order("created_at", { ascending: false })
      .limit(40)),
    safeQuery(supabaseClient
      .from("pagamentos")
      .select("id, pedido_id, entrega_id, valor_total, valor_pago, valor_pendente, status, data_pagamento, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("cliente_id", clienteId)
      .order("created_at", { ascending: false })
      .limit(40))
  ]);

  const agenda = await loadAgendaForPedidos(pedidos.map((pedido) => pedido.id));
  const statusHistory = await loadStatusHistory([
    clienteId,
    ...pedidos.map((pedido) => pedido.id),
    ...entregas.map((entrega) => entrega.id),
    ...pagamentos.map((pagamento) => pagamento.id)
  ]);

  const auditLogs = await loadAuditLogsForRecords([
    clienteId,
    ...pedidos.map((pedido) => pedido.id),
    ...entregas.map((entrega) => entrega.id),
    ...pagamentos.map((pagamento) => pagamento.id)
  ]);
  const actors = await loadActorsForEvents([...statusHistory, ...auditLogs]);
  const context = { actors };

  return sortTimeline([
    ...pedidos.map((pedido) => eventFromPedido(pedido)),
    ...agenda.map((item) => eventFromAgenda(item)),
    ...entregas.map((entrega) => eventFromEntrega(entrega)),
    ...pagamentos.map((pagamento) => eventFromPagamento(pagamento)),
    ...statusHistory.map((item) => eventFromStatusHistory(item, context)),
    ...auditLogs.map((item) => eventFromAuditLog(item, context))
  ]);
}

export async function loadTruckHistory(caminhaoId, context = {}) {
  const profile = getCurrentProfile();
  const [entregas, agenda, combustiveis, despesas, vinculos, statusHistory] = await Promise.all([
    safeQuery(supabaseClient
      .from("entregas")
      .select("id, numero_entrega, cliente_id, motorista_id, quantidade_entregue_litros, valor_recebido, status, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("caminhao_id", caminhaoId)
      .order("created_at", { ascending: false })
      .limit(40)),
    safeQuery(supabaseClient
      .from("agenda_entregas")
      .select("id, pedido_id, motorista_id, data_inicio, ordem, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("caminhao_id", caminhaoId)
      .order("data_inicio", { ascending: false })
      .limit(40)),
    safeQuery(supabaseClient
      .from("combustiveis")
      .select("id, data, quilometragem, litros, valor_total, posto, status, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("caminhao_id", caminhaoId)
      .order("data", { ascending: false })
      .limit(40)),
    safeQuery(supabaseClient
      .from("despesas")
      .select("id, categoria, data, valor, descricao, status, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("caminhao_id", caminhaoId)
      .order("data", { ascending: false })
      .limit(40)),
    safeQuery(supabaseClient
      .from("caminhao_motoristas")
      .select("id, motorista_id, data_inicio, data_fim, tipo, observacoes, ativo, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("caminhao_id", caminhaoId)
      .order("data_inicio", { ascending: false })
      .limit(80)),
    loadStatusHistory([caminhaoId])
  ]);

  const auditLogs = await loadAuditLogsForRecords([
    caminhaoId,
    ...entregas.map((entrega) => entrega.id),
    ...agenda.map((item) => item.id),
    ...combustiveis.map((fuel) => fuel.id),
    ...despesas.map((expense) => expense.id),
    ...vinculos.map((assignment) => assignment.id)
  ]);
  const actors = await loadActorsForEvents([...statusHistory, ...auditLogs]);
  const timelineContext = { ...context, actors };

  return sortTimeline([
    ...entregas.map((entrega) => eventFromEntrega(entrega, timelineContext)),
    ...agenda.map((item) => eventFromAgenda(item, timelineContext)),
    ...combustiveis.map((fuel) => eventFromFuel(fuel)),
    ...despesas.map((expense) => eventFromExpense(expense)),
    ...vinculos.map((assignment) => eventFromTruckAssignment(assignment, timelineContext)),
    ...statusHistory.map((item) => eventFromStatusHistory(item, timelineContext)),
    ...auditLogs.map((item) => eventFromAuditLog(item, timelineContext))
  ]);
}

export async function loadEmployeeHistory(funcionarioId, context = {}) {
  const profile = getCurrentProfile();
  const [agenda, entregas, vinculos, supervisorAsEmployee, supervisorAsLeader, statusHistory] = await Promise.all([
    safeQuery(supabaseClient
      .from("agenda_entregas")
      .select("id, pedido_id, caminhao_id, data_inicio, ordem, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("motorista_id", funcionarioId)
      .order("data_inicio", { ascending: false })
      .limit(40)),
    safeQuery(supabaseClient
      .from("entregas")
      .select("id, numero_entrega, cliente_id, caminhao_id, quantidade_entregue_litros, valor_recebido, status, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("motorista_id", funcionarioId)
      .order("created_at", { ascending: false })
      .limit(40)),
    safeQuery(supabaseClient
      .from("caminhao_motoristas")
      .select("id, caminhao_id, data_inicio, data_fim, tipo, observacoes, ativo, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("motorista_id", funcionarioId)
      .order("data_inicio", { ascending: false })
      .limit(80)),
    safeQuery(supabaseClient
      .from("supervisor_funcionarios")
      .select("id, supervisor_id, data_inicio, data_fim, observacoes, ativo, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("funcionario_id", funcionarioId)
      .order("data_inicio", { ascending: false })
      .limit(80)),
    safeQuery(supabaseClient
      .from("supervisor_funcionarios")
      .select("id, funcionario_id, data_inicio, data_fim, observacoes, ativo, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("supervisor_id", funcionarioId)
      .order("data_inicio", { ascending: false })
      .limit(80)),
    loadStatusHistory([funcionarioId])
  ]);

  const auditLogs = await loadAuditLogsForRecords([
    funcionarioId,
    ...agenda.map((item) => item.id),
    ...entregas.map((entrega) => entrega.id),
    ...vinculos.map((assignment) => assignment.id),
    ...supervisorAsEmployee.map((link) => link.id),
    ...supervisorAsLeader.map((link) => link.id)
  ]);
  const actors = await loadActorsForEvents([...statusHistory, ...auditLogs]);
  const timelineContext = { ...context, actors };

  return sortTimeline([
    ...agenda.map((item) => eventFromAgenda(item, timelineContext)),
    ...entregas.map((entrega) => eventFromEntrega(entrega, timelineContext)),
    ...vinculos.map((assignment) => eventFromTruckAssignment(assignment, timelineContext)),
    ...supervisorAsEmployee.map((link) => eventFromSupervisorLink(link, timelineContext, "employee")),
    ...supervisorAsLeader.map((link) => eventFromSupervisorLink(link, timelineContext, "leader")),
    ...statusHistory.map((item) => eventFromStatusHistory(item, timelineContext)),
    ...auditLogs.map((item) => eventFromAuditLog(item, timelineContext))
  ]);
}

export async function loadOrderHistory(pedidoId, context = {}) {
  const profile = getCurrentProfile();
  const [agenda, entregas, pagamentos, statusHistory, auditLogs] = await Promise.all([
    safeQuery(supabaseClient
      .from("agenda_entregas")
      .select("id, pedido_id, motorista_id, caminhao_id, data_inicio, ordem, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("pedido_id", pedidoId)
      .order("data_inicio", { ascending: false })
      .limit(20)),
    safeQuery(supabaseClient
      .from("entregas")
      .select("id, numero_entrega, cliente_id, caminhao_id, motorista_id, quantidade_entregue_litros, valor_recebido, status, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("pedido_id", pedidoId)
      .order("created_at", { ascending: false })
      .limit(20)),
    safeQuery(supabaseClient
      .from("pagamentos")
      .select("id, pedido_id, entrega_id, valor_total, valor_pago, valor_pendente, status, data_pagamento, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("pedido_id", pedidoId)
      .order("created_at", { ascending: false })
      .limit(20)),
    loadStatusHistory([pedidoId]),
    loadAuditLogsForRecords([pedidoId])
  ]);

  const actors = await loadActorsForEvents([...statusHistory, ...auditLogs]);
  const timelineContext = { ...context, actors };
  return sortTimeline([
    ...agenda.map((item) => eventFromAgenda(item, timelineContext)),
    ...entregas.map((entrega) => eventFromEntrega(entrega, timelineContext)),
    ...pagamentos.map((pagamento) => eventFromPagamento(pagamento)),
    ...statusHistory.map((item) => eventFromStatusHistory(item, timelineContext)),
    ...auditLogs.map((item) => eventFromAuditLog(item, timelineContext))
  ]);
}

export async function loadDeliveryHistory(entregaId, context = {}) {
  const profile = getCurrentProfile();
  const [reservoirs, pagamentos, recibos, statusHistory, auditLogs] = await Promise.all([
    safeQuery(supabaseClient
      .from("reservatorios_entrega")
      .select("id, descricao, capacidade_litros, quantidade_entregue_litros, observacoes, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("entrega_id", entregaId)
      .order("created_at", { ascending: false })
      .limit(20)),
    safeQuery(supabaseClient
      .from("pagamentos")
      .select("id, pedido_id, entrega_id, valor_total, valor_pago, valor_pendente, status, data_pagamento, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("entrega_id", entregaId)
      .order("created_at", { ascending: false })
      .limit(20)),
    safeQuery(supabaseClient
      .from("recibos")
      .select("id, numero_recibo, entrega_id, pagamento_id, status, created_at")
      .eq("empresa_id", profile.empresa_id)
      .eq("entrega_id", entregaId)
      .order("created_at", { ascending: false })
      .limit(20)),
    loadStatusHistory([entregaId]),
    loadAuditLogsForRecords([entregaId])
  ]);

  const actors = await loadActorsForEvents([...statusHistory, ...auditLogs]);
  const timelineContext = { ...context, actors };
  return sortTimeline([
    ...reservoirs.map((reservoir) => eventFromReservoir(reservoir)),
    ...pagamentos.map((pagamento) => eventFromPagamento(pagamento)),
    ...recibos.map((recibo) => eventFromReceipt(recibo)),
    ...statusHistory.map((item) => eventFromStatusHistory(item, timelineContext)),
    ...auditLogs.map((item) => eventFromAuditLog(item, timelineContext))
  ]);
}

export async function loadPaymentHistory(pagamentoId, context = {}) {
  const [statusHistory, auditLogs] = await Promise.all([
    loadStatusHistory([pagamentoId]),
    loadAuditLogsForRecords([pagamentoId])
  ]);

  const actors = await loadActorsForEvents([...statusHistory, ...auditLogs]);
  const timelineContext = { ...context, actors };
  return sortTimeline([
    ...statusHistory.map((item) => eventFromStatusHistory(item, timelineContext)),
    ...auditLogs.map((item) => eventFromAuditLog(item, timelineContext))
  ]);
}

export function renderTimeline(events, emptyMessage = "Nenhum historico encontrado.") {
  if (!events.length) {
    return `<div class="empty-state">${escapeHtml(emptyMessage)}</div>`;
  }

  return `
    <div class="timeline-list">
      ${events.map((event) => `
        <article class="timeline-item">
          <div class="timeline-marker"></div>
          <div class="timeline-content">
            <div class="timeline-heading">
              <strong>${escapeHtml(event.title)}</strong>
              <span>${escapeHtml(formatDateTime(event.date))}</span>
            </div>
            <p>${escapeHtml(event.description || "-")}</p>
            ${event.meta ? `<small>${escapeHtml(event.meta)}</small>` : ""}
          </div>
        </article>
      `).join("")}
    </div>
  `;
}

export async function recordStatusHistory({ entidadeTipo, entidadeId, statusAnterior = null, statusNovo, observacao = "" }) {
  const profile = getCurrentProfile();
  if (!profile?.empresa_id || !entidadeTipo || !entidadeId || !statusNovo || statusAnterior === statusNovo) {
    return;
  }

  await supabaseClient
    .from("status_historico")
    .insert({
      empresa_id: profile.empresa_id,
      entidade_tipo: entidadeTipo,
      entidade_id: entidadeId,
      status_anterior: statusAnterior,
      status_novo: statusNovo,
      observacao,
      created_by: profile.id
    });
}

async function loadAgendaForPedidos(pedidoIds) {
  if (!pedidoIds.length) {
    return [];
  }

  const profile = getCurrentProfile();
  return safeQuery(supabaseClient
    .from("agenda_entregas")
    .select("id, pedido_id, motorista_id, caminhao_id, data_inicio, ordem, created_at")
    .eq("empresa_id", profile.empresa_id)
    .in("pedido_id", pedidoIds)
    .order("data_inicio", { ascending: false })
    .limit(80));
}

async function loadStatusHistory(entityIds) {
  const ids = [...new Set(entityIds.filter(Boolean))];
  if (!ids.length) {
    return [];
  }

  const profile = getCurrentProfile();
  return safeQuery(supabaseClient
    .from("status_historico")
    .select("id, entidade_tipo, entidade_id, status_anterior, status_novo, observacao, created_by, created_at")
    .eq("empresa_id", profile.empresa_id)
    .in("entidade_id", ids)
    .order("created_at", { ascending: false })
    .limit(80));
}

async function loadAuditLogsForRecords(recordIds) {
  const ids = [...new Set(recordIds.filter(Boolean))];
  if (!ids.length) {
    return [];
  }

  const profile = getCurrentProfile();
  return safeQuery(supabaseClient
    .from("audit_logs")
    .select("id, actor_id, table_name, record_id, action, changed_fields, old_data, new_data, created_at")
    .eq("empresa_id", profile.empresa_id)
    .in("record_id", ids)
    .order("created_at", { ascending: false })
    .limit(80));
}

async function loadActorsForEvents(events) {
  const ids = [...new Set(events.flatMap((event) => [event.actor_id, event.created_by]).filter(Boolean))];
  if (!ids.length) {
    return [];
  }

  const profile = getCurrentProfile();
  return safeQuery(supabaseClient
    .from("perfis")
    .select("id, nome, email")
    .eq("empresa_id", profile.empresa_id)
    .in("id", ids));
}

async function safeQuery(query) {
  const { data, error } = await query;
  if (error) {
    return [];
  }
  return data || [];
}

function eventFromPedido(pedido) {
  return {
    date: pedido.created_at,
    title: `Pedido ${formatOrderStatus(pedido.status)}`,
    description: `${formatLiters(pedido.quantidade_solicitada_litros)} solicitados · ${formatCurrency(pedido.valor_total)}`,
    meta: pedido.data_hora_solicitada ? `Solicitado para ${formatDateTime(pedido.data_hora_solicitada)}` : "Sem agendamento solicitado"
  };
}

function eventFromAgenda(item, context = {}) {
  return {
    date: item.data_inicio || item.created_at,
    title: "Entrega agendada",
    description: `Ordem ${item.ordem || 1}${item.caminhao_id ? ` · ${getTruckLabel(context, item.caminhao_id)}` : ""}`,
    meta: item.motorista_id ? `Motorista: ${getEmployeeLabel(context, item.motorista_id)}` : "Sem motorista definido"
  };
}

function eventFromEntrega(entrega, context = {}) {
  return {
    date: entrega.created_at,
    title: `Entrega ${entrega.numero_entrega ? `#${entrega.numero_entrega}` : "registrada"}`,
    description: `${formatLiters(entrega.quantidade_entregue_litros)} entregues · ${formatCurrency(entrega.valor_recebido)}`,
    meta: [
      formatOrderStatus(entrega.status),
      entrega.cliente_id ? getClientLabel(context, entrega.cliente_id) : "",
      entrega.caminhao_id ? getTruckLabel(context, entrega.caminhao_id) : "",
      entrega.motorista_id ? getEmployeeLabel(context, entrega.motorista_id) : ""
    ].filter(Boolean).join(" · ")
  };
}

function eventFromPagamento(pagamento) {
  return {
    date: pagamento.data_pagamento || pagamento.created_at,
    title: `Pagamento ${formatPaymentStatus(pagamento.status)}`,
    description: `${formatCurrency(pagamento.valor_pago)} pago de ${formatCurrency(pagamento.valor_total)}`,
    meta: Number(pagamento.valor_pendente || 0) > 0 ? `Pendente: ${formatCurrency(pagamento.valor_pendente)}` : "Sem valor pendente"
  };
}

function eventFromReservoir(reservoir) {
  return {
    date: reservoir.created_at,
    title: "Reservatorio registrado",
    description: `${reservoir.descricao || "Reservatorio"} · ${formatLiters(reservoir.quantidade_entregue_litros)}`,
    meta: [
      reservoir.capacidade_litros !== null ? `Capacidade ${formatLiters(reservoir.capacidade_litros)}` : "",
      reservoir.observacoes || ""
    ].filter(Boolean).join(" · ")
  };
}

function eventFromReceipt(recibo) {
  return {
    date: recibo.created_at,
    title: `Recibo ${recibo.numero_recibo ? `#${recibo.numero_recibo}` : "gerado"}`,
    description: formatRecordStatus(recibo.status),
    meta: recibo.pagamento_id ? `Pagamento ${recibo.pagamento_id.slice(0, 8)}` : ""
  };
}

function eventFromFuel(fuel) {
  return {
    date: fuel.data || fuel.created_at,
    title: "Abastecimento",
    description: `${formatLiters(fuel.litros)} · ${formatCurrency(fuel.valor_total)}`,
    meta: [fuel.posto || "Posto nao informado", formatRecordStatus(fuel.status), fuel.quilometragem ? `${formatDecimal(fuel.quilometragem)} km` : ""].filter(Boolean).join(" · ")
  };
}

function eventFromExpense(expense) {
  return {
    date: expense.data || expense.created_at,
    title: `Despesa ${expense.categoria || ""}`.trim(),
    description: formatCurrency(expense.valor),
    meta: [expense.descricao, formatRecordStatus(expense.status)].filter(Boolean).join(" · ")
  };
}

function eventFromTruckAssignment(assignment, context = {}) {
  return {
    date: assignment.data_inicio || assignment.created_at,
    title: assignment.ativo ? "Vinculo ativo" : "Vinculo encerrado",
    description: [
      assignment.caminhao_id ? getTruckLabel(context, assignment.caminhao_id) : "",
      assignment.motorista_id ? getEmployeeLabel(context, assignment.motorista_id) : "",
      formatAssignmentType(assignment.tipo)
    ].filter(Boolean).join(" · "),
    meta: `${formatDate(assignment.data_inicio)} ate ${assignment.data_fim ? formatDate(assignment.data_fim) : "atual"}${assignment.observacoes ? ` · ${assignment.observacoes}` : ""}`
  };
}

function eventFromSupervisorLink(link, context = {}, mode) {
  const person = mode === "leader"
    ? getEmployeeLabel(context, link.funcionario_id)
    : getEmployeeLabel(context, link.supervisor_id);
  return {
    date: link.data_inicio || link.created_at,
    title: mode === "leader" ? "Funcionario supervisionado" : "Supervisor vinculado",
    description: person,
    meta: `${formatDate(link.data_inicio)} ate ${link.data_fim ? formatDate(link.data_fim) : "atual"}${link.observacoes ? ` · ${link.observacoes}` : ""}`
  };
}

function eventFromStatusHistory(item, context = {}) {
  return {
    date: item.created_at,
    title: `Status alterado em ${item.entidade_tipo}`,
    description: `${item.status_anterior || "-"} -> ${item.status_novo}`,
    meta: [item.observacao || "", item.created_by ? `Por ${getActorLabel(context, item.created_by)}` : ""].filter(Boolean).join(" · ")
  };
}

function eventFromAuditLog(log, context = {}) {
  return {
    date: log.created_at,
    title: `${formatTableName(log.table_name)} · ${formatAuditAction(log.action)}`,
    description: formatChangedFields(log.changed_fields),
    meta: [
      log.actor_id ? `Por ${getActorLabel(context, log.actor_id)}` : "Usuario nao identificado",
      log.record_id ? `Registro ${String(log.record_id).slice(0, 8)}` : ""
    ].filter(Boolean).join(" · ")
  };
}

function sortTimeline(events) {
  return events
    .filter((event) => event.date)
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, HISTORY_LIMIT);
}

function getClientLabel(context, id) {
  return context.clientes?.find((item) => item.id === id)?.nome || "Cliente";
}

function getTruckLabel(context, id) {
  const truck = context.caminhoes?.find((item) => item.id === id);
  return truck ? `${truck.nome} · ${truck.placa}` : "Caminhao";
}

function getEmployeeLabel(context, id) {
  return context.funcionarios?.find((item) => item.id === id)?.nome
    || context.motoristas?.find((item) => item.id === id)?.nome
    || "Funcionario";
}

function getActorLabel(context, id) {
  const actor = context.actors?.find((item) => item.id === id);
  return actor?.nome || actor?.email || "Usuario";
}

function formatTableName(tableName) {
  const labels = {
    perfis: "Funcionario",
    clientes: "Cliente",
    locais_entrega: "Local de entrega",
    caminhoes: "Caminhao",
    pedidos: "Pedido",
    agenda_entregas: "Agenda",
    entregas: "Entrega",
    reservatorios_entrega: "Reservatorio",
    pagamentos: "Pagamento",
    recibos: "Recibo",
    combustiveis: "Combustivel",
    despesas: "Despesa",
    caminhao_motoristas: "Motorista x caminhao",
    supervisor_funcionarios: "Supervisor x equipe",
    status_historico: "Historico de status"
  };

  return labels[tableName] || tableName || "Registro";
}

function formatAuditAction(action) {
  const labels = {
    insert: "Criacao",
    update: "Alteracao"
  };

  return labels[action] || action || "Alteracao";
}

function formatChangedFields(fields) {
  if (!Array.isArray(fields) || !fields.length) {
    return "Sem campos detalhados";
  }

  return fields.join(", ");
}

function formatAssignmentType(type) {
  const labels = {
    principal: "Principal",
    substituto: "Substituto",
    temporario: "Temporario"
  };
  return labels[type] || "Principal";
}

function formatOrderStatus(status) {
  const labels = {
    aguardando_confirmacao: "Aguardando confirmacao",
    confirmado: "Confirmado",
    agendado: "Agendado",
    em_rota: "Em rota",
    em_entrega: "Em entrega",
    concluido: "Concluido",
    cancelado: "Cancelado"
  };
  return labels[status] || "Sem status";
}

function formatPaymentStatus(status) {
  const labels = {
    pago: "pago",
    parcial: "parcial",
    pendente: "pendente",
    vencido: "vencido",
    cancelado: "cancelado"
  };
  return labels[status] || "pendente";
}

function formatRecordStatus(status) {
  const labels = {
    ativo: "Ativo",
    cancelado: "Cancelado",
    inativo: "Inativo"
  };
  return labels[status] || "Ativo";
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

function formatDecimal(value) {
  return Number(value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

function formatDate(value) {
  if (!value) {
    return "-";
  }

  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [year, month, day] = text.split("-").map(Number);
    return new Intl.DateTimeFormat("pt-BR").format(new Date(year, month - 1, day));
  }

  return new Intl.DateTimeFormat("pt-BR").format(new Date(value));
}

function formatDateTime(value) {
  if (!value) {
    return "-";
  }

  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return formatDate(text);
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
