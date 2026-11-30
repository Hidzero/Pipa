import { isAdmin, isSupervisor } from "./permissions.js";
import { getCurrentProfile } from "./state.js";
import { supabaseClient } from "./supabase.js";

const NO_MATCH_UUID = "00000000-0000-0000-0000-000000000000";

export async function loadVisibleEmployeeIds({ includeSelf = true } = {}) {
  const profile = getCurrentProfile();
  if (!profile?.id) {
    return [];
  }

  if (isAdmin(profile)) {
    return null;
  }

  if (!isSupervisor(profile)) {
    return [profile.id];
  }

  const { data, error } = await supabaseClient
    .from("supervisor_funcionarios")
    .select("funcionario_id")
    .eq("supervisor_id", profile.id)
    .eq("ativo", true);

  const ids = new Set(includeSelf ? [profile.id] : []);
  if (!error) {
    (data || []).forEach((link) => {
      if (link.funcionario_id) {
        ids.add(link.funcionario_id);
      }
    });
  }

  return [...ids];
}

export function isUnrestrictedEmployeeScope(employeeIds) {
  return employeeIds === null;
}

export function employeeIdInScope(employeeId, employeeIds, { allowUnassigned = false } = {}) {
  if (employeeIds === null) {
    return true;
  }

  if (!employeeId) {
    return allowUnassigned;
  }

  return employeeIds.includes(employeeId);
}

export function filterByEmployeeScope(items, employeeIds, field, options = {}) {
  if (employeeIds === null) {
    return items;
  }

  return items.filter((item) => employeeIdInScope(item[field], employeeIds, options));
}

export function applyEmployeeScope(query, field, employeeIds, { includeUnassigned = false } = {}) {
  if (employeeIds === null) {
    return query;
  }

  if (!employeeIds.length) {
    return includeUnassigned ? query.is(field, null) : query.in(field, [NO_MATCH_UUID]);
  }

  if (includeUnassigned) {
    return query.or(`${field}.is.null,${field}.in.(${employeeIds.join(",")})`);
  }

  return query.in(field, employeeIds);
}

export function describeEmployeeScope(employeeIds) {
  if (employeeIds === null) {
    return "Acesso total da empresa";
  }

  return `${employeeIds.length} funcionario${employeeIds.length === 1 ? "" : "s"} no escopo`;
}
