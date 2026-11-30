export function getAccessLevel(profile) {
  if (profile?.nivel_acesso) {
    return profile.nivel_acesso;
  }

  return profile?.funcao === "administrador" ? "administrador" : "funcionario";
}

export function getOperationalRole(profile) {
  return profile?.funcao || "atendente";
}

export function isAdmin(profile) {
  return getAccessLevel(profile) === "administrador";
}

export function isSupervisor(profile) {
  return getAccessLevel(profile) === "supervisor";
}

export function isEmployee(profile) {
  return getAccessLevel(profile) === "funcionario";
}

export function isDriver(profile) {
  return getOperationalRole(profile) === "motorista";
}

export function isDriverEmployee(profile) {
  return isEmployee(profile) && isDriver(profile);
}

export function isFinance(profile) {
  return getOperationalRole(profile) === "financeiro";
}

export function canManageOperations(profile) {
  return isAdmin(profile) || isSupervisor(profile);
}

export function canManageCompany(profile) {
  return isAdmin(profile);
}

export function canManageCompanySettings(profile) {
  return isAdmin(profile);
}

export function canManageCustomers(profile) {
  return isAdmin(profile) || isSupervisor(profile);
}

export function canDeactivateCustomers(profile) {
  return isAdmin(profile);
}

export function canViewTeam(profile) {
  return isAdmin(profile) || isSupervisor(profile);
}

export function canManageEmployees(profile) {
  return isAdmin(profile);
}

export function canManageTruckAssignments(profile) {
  return isAdmin(profile) || isSupervisor(profile);
}

export function canCreateOrders(profile) {
  return isAdmin(profile) || isSupervisor(profile);
}

export function canEditOrderOperations(profile) {
  return isAdmin(profile) || isSupervisor(profile);
}

export function canEditOrderFinancials(profile) {
  return isAdmin(profile);
}

export function canCancelOrders(profile) {
  return isAdmin(profile);
}

export function canManageSchedule(profile) {
  return isAdmin(profile) || isSupervisor(profile);
}

export function canOperateDeliveries(profile) {
  return isAdmin(profile) || isSupervisor(profile) || isDriverEmployee(profile);
}

export function canViewFinance(profile) {
  return isAdmin(profile) || isFinance(profile);
}

export function canManageFinance(profile) {
  return isAdmin(profile) || isFinance(profile);
}

export function canViewAudit(profile) {
  return isAdmin(profile);
}

export function canAccessRouteByProfile(route, profile) {
  if (!profile) {
    return false;
  }

  if (route === "/sincronizacao") {
    return true;
  }

  if (isAdmin(profile)) {
    return true;
  }

  if (isSupervisor(profile)) {
    return ["/dashboard", "/clientes", "/funcionarios", "/caminhoes", "/pedidos", "/agenda", "/rota"].includes(route);
  }

  if (isFinance(profile)) {
    return ["/dashboard", "/financeiro", "/relatorios"].includes(route);
  }

  if (isDriverEmployee(profile)) {
    return ["/dashboard", "/rota"].includes(route);
  }

  return ["/dashboard"].includes(route);
}

export function getPermissionSnapshot(profile) {
  const routes = ["/dashboard", "/clientes", "/funcionarios", "/caminhoes", "/pedidos", "/agenda", "/rota", "/financeiro", "/relatorios", "/auditoria", "/configuracoes", "/sincronizacao"];
  return {
    nivel_acesso: getAccessLevel(profile),
    funcao: getOperationalRole(profile),
    rotas: routes.reduce((accumulator, route) => {
      accumulator[route] = canAccessRouteByProfile(route, profile);
      return accumulator;
    }, {}),
    acoes: {
      gerenciar_empresa: canManageCompany(profile),
      gerenciar_configuracoes: canManageCompanySettings(profile),
      ver_equipe: canViewTeam(profile),
      gerenciar_funcionarios: canManageEmployees(profile),
      gerenciar_vinculos_caminhao: canManageTruckAssignments(profile),
      criar_pedidos: canCreateOrders(profile),
      editar_pedidos_operacionais: canEditOrderOperations(profile),
      editar_pedidos_financeiros: canEditOrderFinancials(profile),
      cancelar_pedidos: canCancelOrders(profile),
      gerenciar_agenda: canManageSchedule(profile),
      operar_entregas: canOperateDeliveries(profile),
      ver_financeiro: canViewFinance(profile),
      gerenciar_financeiro: canManageFinance(profile),
      ver_auditoria: canViewAudit(profile)
    }
  };
}

export function formatAccessLevel(profile) {
  const labels = {
    administrador: "Administrador da empresa",
    supervisor: "Supervisor",
    funcionario: "Funcionario"
  };

  return labels[getAccessLevel(profile)] || "Funcionario";
}

export function formatOperationalRole(profile) {
  const labels = {
    administrador: "Administrador",
    atendente: "Atendente",
    motorista: "Motorista",
    financeiro: "Financeiro"
  };

  return profile?.cargo || labels[getOperationalRole(profile)] || "Funcionario";
}
