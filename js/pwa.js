import { showToast } from "./ui.js";

const INSTALL_DISMISSED_KEY = "pipa.installDismissedAt";
const INSTALL_DISMISS_DAYS = 14;

let installPromptEvent = null;
let updateReloadShown = false;

export function setupPwaLifecycle(registration) {
  setupInstallPrompt();
  setupUpdateNotice(registration);
}

function setupInstallPrompt() {
  if (isStandalone() || wasInstallDismissedRecently()) {
    return;
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPromptEvent = event;
    renderInstallPrompt();
  });

  window.addEventListener("appinstalled", () => {
    installPromptEvent = null;
    removeInstallPrompt();
    localStorage.removeItem(INSTALL_DISMISSED_KEY);
    showToast("App instalado.");
  });
}

function setupUpdateNotice(registration) {
  if (!registration) {
    return;
  }

  const hadController = Boolean(navigator.serviceWorker.controller);

  registration.addEventListener("updatefound", () => {
    const worker = registration.installing;
    if (!worker) {
      return;
    }

    worker.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller) {
        showUpdatePrompt();
      }
    });
  });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || updateReloadShown) {
      return;
    }
    updateReloadShown = true;
    showUpdatePrompt();
  });
}

function renderInstallPrompt() {
  if (!installPromptEvent || document.querySelector("#pwa-install-prompt")) {
    return;
  }

  const prompt = document.createElement("div");
  prompt.id = "pwa-install-prompt";
  prompt.className = "pwa-prompt";
  prompt.innerHTML = `
    <div>
      <strong>Instalar Pipa</strong>
      <span>Acesso rapido na tela inicial.</span>
    </div>
    <div class="pwa-prompt-actions">
      <button class="button compact-button" type="button" id="pwa-install-button">Instalar</button>
      <button class="ghost-button compact-button" type="button" id="pwa-dismiss-button" aria-label="Fechar">Agora nao</button>
    </div>
  `;
  document.body.appendChild(prompt);

  document.querySelector("#pwa-install-button")?.addEventListener("click", async () => {
    if (!installPromptEvent) {
      removeInstallPrompt();
      return;
    }

    installPromptEvent.prompt();
    await installPromptEvent.userChoice;
    installPromptEvent = null;
    removeInstallPrompt();
  });

  document.querySelector("#pwa-dismiss-button")?.addEventListener("click", () => {
    localStorage.setItem(INSTALL_DISMISSED_KEY, new Date().toISOString());
    removeInstallPrompt();
  });
}

function showUpdatePrompt() {
  if (document.querySelector("#pwa-update-prompt")) {
    return;
  }

  const prompt = document.createElement("div");
  prompt.id = "pwa-update-prompt";
  prompt.className = "pwa-prompt update-prompt";
  prompt.innerHTML = `
    <div>
      <strong>Atualizacao disponivel</strong>
      <span>Recarregue para usar a versao mais recente.</span>
    </div>
    <div class="pwa-prompt-actions">
      <button class="button compact-button" type="button" id="pwa-reload-button">Recarregar</button>
      <button class="ghost-button compact-button" type="button" id="pwa-update-dismiss-button" aria-label="Fechar">Depois</button>
    </div>
  `;
  document.body.appendChild(prompt);

  document.querySelector("#pwa-reload-button")?.addEventListener("click", () => {
    window.location.reload();
  });

  document.querySelector("#pwa-update-dismiss-button")?.addEventListener("click", () => {
    prompt.remove();
  });
}

function removeInstallPrompt() {
  document.querySelector("#pwa-install-prompt")?.remove();
}

function wasInstallDismissedRecently() {
  const dismissedAt = localStorage.getItem(INSTALL_DISMISSED_KEY);
  if (!dismissedAt) {
    return false;
  }

  const dismissedTime = new Date(dismissedAt).getTime();
  if (Number.isNaN(dismissedTime)) {
    return false;
  }

  return Date.now() - dismissedTime < INSTALL_DISMISS_DAYS * 24 * 60 * 60 * 1000;
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches
    || window.navigator.standalone === true;
}
