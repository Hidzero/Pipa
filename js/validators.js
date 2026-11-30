export function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

export function validateCpfCnpj(value, options = {}) {
  const required = Boolean(options.required);
  const digits = onlyDigits(value);

  if (!digits) {
    return required
      ? invalid("Informe o CPF ou CNPJ.")
      : valid(null);
  }

  if (digits.length === 11) {
    return isValidCpf(digits) ? valid(digits) : invalid("Informe um CPF valido.");
  }

  if (digits.length === 14) {
    return isValidCnpj(digits) ? valid(digits) : invalid("Informe um CNPJ valido.");
  }

  return invalid("CPF deve ter 11 digitos e CNPJ deve ter 14 digitos.");
}

export function validateBrazilianPhone(value, options = {}) {
  const required = Boolean(options.required);
  let digits = onlyDigits(value);

  if (!digits) {
    return required
      ? invalid("Informe o telefone.")
      : valid(null);
  }

  if (digits.length === 12 || digits.length === 13) {
    digits = digits.startsWith("55") ? digits.slice(2) : digits;
  }

  if (!/^\d{10,11}$/.test(digits)) {
    return invalid("Informe um telefone valido com DDD.");
  }

  return valid(digits);
}

export function validateBrazilianPlate(value, options = {}) {
  const required = Boolean(options.required);
  const plate = String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

  if (!plate) {
    return required
      ? invalid("Informe a placa do caminhao.")
      : valid(null);
  }

  const oldPlate = /^[A-Z]{3}[0-9]{4}$/;
  const mercosulPlate = /^[A-Z]{3}[0-9][A-Z][0-9]{2}$/;
  if (!oldPlate.test(plate) && !mercosulPlate.test(plate)) {
    return invalid("Informe uma placa valida. Exemplos: ABC1234 ou ABC1D23.");
  }

  return valid(plate);
}

export function validateDateInput(value, message = "Informe uma data valida.") {
  const text = String(value || "").trim();
  if (!text) {
    return invalid(message);
  }

  const date = new Date(text.includes("T") ? text : `${text}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return invalid(message);
  }

  return valid(text);
}

export function validateOptionalDateInput(value, message = "Informe uma data valida.") {
  const text = String(value || "").trim();
  if (!text) {
    return valid(null);
  }
  return validateDateInput(text, message);
}

export function isEndBeforeStart(startValue, endValue) {
  if (!startValue || !endValue) {
    return false;
  }

  const start = new Date(String(startValue).includes("T") ? startValue : `${startValue}T00:00:00`);
  const end = new Date(String(endValue).includes("T") ? endValue : `${endValue}T00:00:00`);
  return !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end < start;
}

function isValidCpf(cpf) {
  if (/^(\d)\1+$/.test(cpf)) {
    return false;
  }

  const check = (size) => {
    const numbers = cpf.slice(0, size).split("").map(Number);
    const sum = numbers.reduce((total, number, index) => total + number * (size + 1 - index), 0);
    const digit = (sum * 10) % 11;
    return (digit === 10 ? 0 : digit) === Number(cpf[size]);
  };

  return check(9) && check(10);
}

function isValidCnpj(cnpj) {
  if (/^(\d)\1+$/.test(cnpj)) {
    return false;
  }

  const check = (size, weights) => {
    const numbers = cnpj.slice(0, size).split("").map(Number);
    const sum = numbers.reduce((total, number, index) => total + number * weights[index], 0);
    const rest = sum % 11;
    const digit = rest < 2 ? 0 : 11 - rest;
    return digit === Number(cnpj[size]);
  };

  return check(12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    && check(13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
}

function valid(value) {
  return { ok: true, value, message: "" };
}

function invalid(message) {
  return { ok: false, value: null, message };
}
