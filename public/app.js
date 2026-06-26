(function () {
  const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  let currentUser = null;
  let state = null;
  let billFilter = "todos";
  let temporaryNotice = "";
  let refreshTimer = null;

  const els = {
    authScreen: document.querySelector("#authScreen"),
    loginCard: document.querySelector("#loginCard"),
    resetCard: document.querySelector("#resetCard"),
    passwordCard: document.querySelector("#passwordCard"),
    appShell: document.querySelector("#appShell"),
    loginForm: document.querySelector("#loginForm"),
    resetRequestForm: document.querySelector("#resetRequestForm"),
    passwordForm: document.querySelector("#passwordForm"),
    showResetBtn: document.querySelector("#showResetBtn"),
    backToLoginBtn: document.querySelector("#backToLoginBtn"),
    logoutBtn: document.querySelector("#logoutBtn"),
    pageTitle: document.querySelector("#pageTitle"),
    roleLabel: document.querySelector("#roleLabel"),
    workshopLabel: document.querySelector("#workshopLabel"),
    workshopLogo: document.querySelector("#workshopLogo"),
    userLabel: document.querySelector("#userLabel"),
    cashStatus: document.querySelector("#cashStatus"),
    metrics: document.querySelector("#metrics"),
    adminMessage: document.querySelector("#adminMessage"),
    metricExpected: document.querySelector("#metricExpected"),
    metricCounted: document.querySelector("#metricCounted"),
    metricDifference: document.querySelector("#metricDifference"),
    metricOpenBills: document.querySelector("#metricOpenBills"),
    todayMovements: document.querySelector("#todayMovements"),
    movementEditList: document.querySelector("#movementEditList"),
    upcomingBills: document.querySelector("#upcomingBills"),
    billList: document.querySelector("#billList"),
    historyList: document.querySelector("#historyList"),
    approvalList: document.querySelector("#approvalList"),
    approvalPreview: document.querySelector("#approvalPreview"),
    timeClockForm: document.querySelector("#timeClockForm"),
    timeList: document.querySelector("#timeList"),
    restoreForm: document.querySelector("#restoreForm"),
    countPreview: document.querySelector("#countPreview"),
    openForm: document.querySelector("#openForm"),
    closeForm: document.querySelector("#closeForm"),
    movementForm: document.querySelector("#movementForm"),
    billForm: document.querySelector("#billForm"),
    userCreateForm: document.querySelector("#userCreateForm"),
    teamList: document.querySelector("#teamList"),
    resetRequestList: document.querySelector("#resetRequestList"),
    workshopCreateForm: document.querySelector("#workshopCreateForm"),
    adminUserCreateForm: document.querySelector("#adminUserCreateForm"),
    adminWorkshopSelect: document.querySelector("#adminWorkshopSelect"),
    adminWorkshopList: document.querySelector("#adminWorkshopList"),
    adminResetList: document.querySelector("#adminResetList"),
    adminUserList: document.querySelector("#adminUserList"),
    toast: document.querySelector("#toast"),
  };

  els.loginForm.addEventListener("submit", onLogin);
  els.resetRequestForm.addEventListener("submit", onPasswordResetRequest);
  els.passwordForm.addEventListener("submit", onChangePassword);
  els.showResetBtn.addEventListener("click", showResetRequest);
  els.backToLoginBtn.addEventListener("click", showLogin);
  els.logoutBtn.addEventListener("click", onLogout);
  els.openForm.addEventListener("submit", onOpenCash);
  els.closeForm.addEventListener("submit", onCloseCash);
  els.closeForm.addEventListener("input", updateCountPreview);
  els.movementForm.addEventListener("submit", onSaveMovement);
  els.billForm.addEventListener("submit", onSaveBill);
  els.timeClockForm.addEventListener("submit", onClockTime);
  els.restoreForm.addEventListener("submit", onRestoreBackup);
  els.userCreateForm.addEventListener("submit", onCreateTeamUser);
  els.workshopCreateForm.addEventListener("submit", onCreateWorkshop);
  els.adminUserCreateForm.addEventListener("submit", onCreateAdminUser);

  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => switchView(tab.dataset.view));
  });

  document.querySelectorAll("[data-jump]").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.jump));
  });

  document.querySelectorAll(".filter").forEach((button) => {
    button.addEventListener("click", () => {
      billFilter = button.dataset.filter;
      document.querySelectorAll(".filter").forEach((item) => item.classList.remove("is-active"));
      button.classList.add("is-active");
      renderBills();
    });
  });

  init();

  async function init() {
    try {
      const result = await api("/api/me");
      currentUser = result.user;
      if (!currentUser) {
        showLogin();
        return;
      }
      if (currentUser.requiresPasswordChange) {
        showPasswordChange();
        return;
      }
      await showApp();
    } catch (error) {
      showLogin();
    }
  }

  async function onLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const result = await api("/api/login", { method: "POST", body: formObject(form) });
      currentUser = result.user;
      form.reset();
      if (currentUser.requiresPasswordChange) {
        showPasswordChange();
        return;
      }
      await showApp();
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onPasswordResetRequest(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const result = await api("/api/password-reset/request", { method: "POST", body: formObject(form) });
      form.reset();
      showToast(result.message || "Pedido enviado.");
      showLogin();
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onChangePassword(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await api("/api/change-password", { method: "POST", body: formObject(form) });
      currentUser.requiresPasswordChange = false;
      form.reset();
      showToast("Senha alterada.");
      await showApp();
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onLogout() {
    await api("/api/logout", { method: "POST", body: {} }).catch(() => {});
    currentUser = null;
    state = null;
    stopPolling();
    showLogin();
  }

  async function showApp() {
    els.authScreen.classList.add("hidden");
    els.appShell.classList.remove("hidden");
    await loadState();
    applyRoleLayout();
    render();
    switchView(isAdmin() ? "admin" : isMechanic() ? "ponto" : "dashboard");
    startPolling();
  }

  function showLogin() {
    els.authScreen.classList.remove("hidden");
    els.loginCard.classList.remove("hidden");
    els.resetCard.classList.add("hidden");
    els.passwordCard.classList.add("hidden");
    els.appShell.classList.add("hidden");
  }

  function showResetRequest() {
    els.authScreen.classList.remove("hidden");
    els.loginCard.classList.add("hidden");
    els.resetCard.classList.remove("hidden");
    els.passwordCard.classList.add("hidden");
    els.appShell.classList.add("hidden");
  }

  function showPasswordChange() {
    els.authScreen.classList.remove("hidden");
    els.loginCard.classList.add("hidden");
    els.resetCard.classList.add("hidden");
    els.passwordCard.classList.remove("hidden");
    els.appShell.classList.add("hidden");
  }

  async function loadState() {
    state = await api("/api/state");
    currentUser = state.user || currentUser;
  }

  function applyRoleLayout() {
    const admin = isAdmin();
    const owner = isOwner();
    const mechanic = isMechanic();
    const pendingApprovals = (state.approvalRequests || []).filter((item) => item.status === "pending").length;
    els.userLabel.textContent = `${currentUser.name} (${currentUser.roleLabel})`;
    els.workshopLabel.textContent = admin ? "Supervisor geral" : state.workshop.name;
    els.roleLabel.textContent = admin ? "Admin supervisor" : owner ? "Painel do dono" : mechanic ? "Ponto mecanico" : "Painel do funcionario";
    els.workshopLogo.classList.toggle("hidden", admin || !/salvianos/i.test(state.workshop ? state.workshop.name : ""));

    document.querySelectorAll(".admin-tab").forEach((item) => item.classList.toggle("hidden", !admin));
    document.querySelectorAll(".owner-tab").forEach((item) => item.classList.toggle("hidden", !owner));
    document.querySelectorAll(".workshop-tab, .workshop-only").forEach((item) => item.classList.toggle("hidden", admin));
    document.querySelectorAll(".finance-tab").forEach((item) => item.classList.toggle("hidden", admin || mechanic));
    document.querySelectorAll(".employee-approval, .employee-note").forEach((item) => item.classList.toggle("hidden", !isEmployee()));
    els.adminMessage.classList.toggle("hidden", !admin);
    els.metrics.classList.toggle("hidden", admin || mechanic);
    els.cashStatus.classList.toggle("hidden", admin || mechanic);
    const approvalTab = document.querySelector('[data-view="aprovacoes"]');
    if (approvalTab && pendingApprovals) approvalTab.textContent = `Aprovacoes (${pendingApprovals})`;
    if (approvalTab && !pendingApprovals) approvalTab.textContent = "Aprovacoes";
  }

  function render() {
    applyRoleLayout();
    if (isAdmin()) {
      renderAdmin();
      renderAdminHistory();
      renderTimeClock();
      renderApprovals();
      return;
    }
    renderWorkshopState();
    if (isOwner()) renderTeam();
    renderApprovals();
    renderTimeClock();
  }

  function renderWorkshopState() {
    const currentCash = state.currentCash;
    const movements = state.movements || [];
    const latestClosed = (state.sessions || [])[0];
    const expected = currentCash ? expectedCash(currentCash, movements) : latestClosed ? latestClosed.expected_amount_cents : 0;
    const counted = currentCash ? 0 : latestClosed ? latestClosed.counted_amount_cents : 0;
    const difference = currentCash ? 0 : latestClosed ? latestClosed.difference_cents : 0;
    const openBills = (state.bills || []).filter((bill) => bill.status === "aberto").length;

    els.cashStatus.textContent = currentCash ? `Aberto por ${currentCash.opened_by_name}` : "Caixa nao aberto";
    els.cashStatus.classList.toggle("open", Boolean(currentCash));
    els.metricExpected.textContent = money.format(expected / 100);
    els.metricCounted.textContent = money.format(counted / 100);
    els.metricDifference.textContent = money.format(difference / 100);
    els.metricDifference.className = difference < 0 ? "negative" : "positive";
    els.metricOpenBills.textContent = openBills;

    renderMovements();
    renderMovementEditor();
    renderUpcomingBills();
    renderBills();
    renderApprovalPreview();
    renderHistory();
    updateCountPreview();
  }

  function renderMovements() {
    const movements = state.movements || [];
    if (!movements.length) {
      els.todayMovements.innerHTML = emptyHtml();
      return;
    }

    els.todayMovements.innerHTML = movements.slice(0, 8).map((item) => {
      const sign = item.type === "entrada" ? "+" : "-";
      const amountClass = item.type === "entrada" ? "positive" : "negative";
      return `
        <article class="row">
          <div class="row-top">
            <strong>${escapeHtml(item.description)}</strong>
            <span class="amount ${amountClass}">${sign} ${money.format(item.amount_cents / 100)}</span>
          </div>
          <span class="muted">${escapeHtml(item.operator_name)} - ${formatDateTime(item.created_at)}</span>
          ${item.approved_by_name ? `<span class="muted">Aprovado por ${escapeHtml(item.approved_by_name)}</span>` : ""}
        </article>
      `;
    }).join("");
  }

  function renderMovementEditor() {
    const movements = state.movements || [];
    if (!movements.length) {
      els.movementEditList.innerHTML = emptyHtml();
      return;
    }

    els.movementEditList.innerHTML = movements.map((item) => `
      <form class="edit-row inline-edit" data-movement-id="${item.id}">
        <label>Tipo
          <select name="type">
            <option value="entrada" ${item.type === "entrada" ? "selected" : ""}>Entrada</option>
            <option value="saida" ${item.type === "saida" ? "selected" : ""}>Saida</option>
          </select>
        </label>
        <label>Descricao<input name="description" value="${escapeAttribute(item.description)}" /></label>
        <label>Valor<input name="amount" inputmode="decimal" value="${moneyValue(item.amount_cents)}" /></label>
        <button class="small-action" type="submit">Salvar edicao</button>
        <span class="muted">Lancado por ${escapeHtml(item.operator_name)}</span>
      </form>
    `).join("");

    els.movementEditList.querySelectorAll("[data-movement-id]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const data = formObject(form);
        try {
          state = await api(`/api/cash/movements/${form.dataset.movementId}`, {
            method: "PATCH",
            body: {
              type: data.type,
              description: data.description,
              amountCents: toCents(data.amount)
            }
          });
          render();
          showToast(state.approvalMessage || "Movimento atualizado.");
        } catch (error) {
          showToast(error.message);
        }
      });
    });
  }

  function renderUpcomingBills() {
    const bills = (state.bills || []).filter((bill) => bill.status === "aberto" && bill.due_date <= todayKey()).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 5);
    if (!bills.length) {
      els.upcomingBills.innerHTML = emptyHtml();
      return;
    }
    els.upcomingBills.innerHTML = bills.map((bill) => `
      <article class="row">
        <div class="row-top">
          <strong>${escapeHtml(bill.person)}</strong>
          <span class="tag ${billUrgent(bill) ? "alert" : ""}">${formatDate(bill.due_date)}</span>
        </div>
        <span class="muted">${money.format(bill.amount_cents / 100)} - conferido por ${escapeHtml(bill.checked_by_name)}</span>
      </article>
    `).join("");
  }

  function renderBills() {
    const filtered = (state.bills || []).filter((bill) => {
      if (billFilter === "todos") return true;
      if (billFilter === "diario") return bill.status === "aberto" && bill.due_date === todayKey();
      if (billFilter === "pago") return bill.status === "pago";
      if (billFilter === "urgente") return billUrgent(bill);
      if (billFilter === "critico") return Boolean(bill.must_not_delay);
      return true;
    });
    if (!filtered.length) {
      els.billList.innerHTML = emptyHtml();
      return;
    }

    els.billList.innerHTML = filtered.map((bill) => {
      const alert = billUrgent(bill);
      const status = bill.status === "pago" ? "Pago" : bill.due_date < todayKey() ? "Vencido" : bill.due_date === todayKey() ? "Vence hoje" : "Em aberto";
      return `
        <article class="bill-row" data-bill-card="${bill.id}">
          <div class="bill-top">
            <div>
              <strong>${escapeHtml(bill.person)}</strong>
              <div class="muted">Vencimento: ${formatDate(bill.due_date)} - ${money.format(bill.amount_cents / 100)}</div>
            </div>
            <span class="tag ${bill.status === "pago" ? "paid" : alert ? "alert" : ""}">${status}</span>
          </div>
          <div class="muted">Conferido por ${escapeHtml(bill.checked_by_name)} - data ${bill.date_ok ? "correta" : "com alerta"}${bill.must_not_delay ? " - nao pode atrasar" : ""}</div>
          <div class="invoice-info">
            <span>${escapeHtml(invoiceSummary(bill))}</span>
            ${bill.danfe_url ? `<a class="small-link" href="${escapeAttribute(bill.danfe_url)}" target="_blank" rel="noopener">Abrir DANFE</a>` : ""}
          </div>
          <form class="inline-edit" data-bill-edit="${bill.id}">
            <label>De quem e<input name="person" value="${escapeAttribute(bill.person)}" /></label>
            <label>Vencimento<input name="dueDate" type="date" value="${escapeAttribute(bill.due_date)}" /></label>
            <label>Valor<input name="amount" inputmode="decimal" value="${moneyValue(bill.amount_cents)}" /></label>
            <label>Chave NF-e<input name="invoiceKey" inputmode="numeric" value="${escapeAttribute(bill.invoice_key || "")}" /></label>
            <label>Pedido/OS<input name="purchaseOrder" value="${escapeAttribute(bill.purchase_order || "")}" /></label>
            <label>Empresa<input name="invoiceCompany" value="${escapeAttribute(bill.invoice_company || "")}" /></label>
            <label>Data correta<select name="dateOk"><option value="sim" ${bill.date_ok ? "selected" : ""}>Sim</option><option value="nao" ${!bill.date_ok ? "selected" : ""}>Nao</option></select></label>
            <label>Nao atrasar<select name="mustNotDelay"><option value="nao" ${!bill.must_not_delay ? "selected" : ""}>Nao</option><option value="sim" ${bill.must_not_delay ? "selected" : ""}>Sim</option></select></label>
            <label>Link DANFE<input name="danfeUrl" value="${escapeAttribute(bill.danfe_url || "")}" /></label>
            <label>Observacao<input name="note" value="${escapeAttribute(bill.note || "")}" /></label>
            <button class="small-action" type="submit">Salvar boleto</button>
          </form>
          <div class="bill-actions">
            <button class="small-action" type="button" data-pay="${bill.id}">${bill.status === "pago" ? "Marcar aberto" : "Marcar pago"}</button>
            <button class="small-action" type="button" data-lookup-invoice="${bill.id}">Buscar nota</button>
            <button class="small-action" type="button" data-delete="${bill.id}">Remover boleto</button>
          </div>
        </article>
      `;
    }).join("");

    els.billList.querySelectorAll("[data-bill-edit]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const data = formObject(form);
        try {
          state = await api(`/api/bills/${form.dataset.billEdit}`, {
            method: "PATCH",
            body: {
              person: data.person,
              dueDate: data.dueDate,
              amountCents: toCents(data.amount),
              dateOk: data.dateOk === "sim",
              note: data.note,
              mustNotDelay: data.mustNotDelay === "sim",
              invoiceKey: data.invoiceKey,
              invoiceCompany: data.invoiceCompany,
              purchaseOrder: data.purchaseOrder,
              danfeUrl: data.danfeUrl
            }
          });
          render();
          showToast(state.approvalMessage || "Boleto atualizado.");
        } catch (error) {
          showToast(error.message);
        }
      });
    });

    els.billList.querySelectorAll("[data-pay]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          state = await api(`/api/bills/${button.dataset.pay}/toggle`, { method: "POST", body: {} });
          render();
        } catch (error) {
          showToast(error.message);
        }
      });
    });

    els.billList.querySelectorAll("[data-lookup-invoice]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          state = await api(`/api/bills/${button.dataset.lookupInvoice}/invoice-lookup`, { method: "POST", body: {} });
          render();
          showToast("Dados da nota atualizados.");
        } catch (error) {
          showToast(error.message);
        }
      });
    });

    els.billList.querySelectorAll("[data-delete]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          state = await api(`/api/bills/${button.dataset.delete}`, { method: "DELETE", body: {} });
          render();
          showToast(state.approvalMessage || "Boleto removido.");
        } catch (error) {
          showToast(error.message);
        }
      });
    });
  }

  function renderApprovalPreview() {
    if (!els.approvalPreview) return;
    const requests = (state.approvalRequests || []).filter((item) => item.status === "pending");
    els.approvalPreview.innerHTML = requests.length ? requests.slice(0, 3).map((item) => `
      <article class="row">
        <div class="row-top">
          <strong>${escapeHtml(item.requested_by_name)}</strong>
          <span class="tag alert">Pendente</span>
        </div>
        <span class="muted">${escapeHtml(item.summary)}</span>
        ${approvalDiffHtml(item)}
      </article>
    `).join("") : emptyHtml();
  }

  function renderApprovals() {
    if (!els.approvalList) return;
    const requests = (state.approvalRequests || []).filter((item) => item.status === "pending");
    if (!requests.length) {
      els.approvalList.innerHTML = emptyHtml();
      renderApprovalPreview();
      return;
    }
    els.approvalList.innerHTML = requests.map((item) => `
      <article class="approval-row" data-approval="${item.id}">
        <div class="row-top">
          <div>
            <strong>${escapeHtml(item.requested_by_name)}</strong>
            <div class="muted">${escapeHtml(item.summary)}</div>
          </div>
          <span class="tag alert">Aguardando</span>
        </div>
        ${approvalDiffHtml(item)}
        <div class="bill-actions">
          <button class="small-action approve" type="button" data-approve="${item.id}">Aprovar</button>
          <button class="small-action" type="button" data-reject="${item.id}">Recusar</button>
        </div>
      </article>
    `).join("");

    els.approvalList.querySelectorAll("[data-approve]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          state = await api(`/api/approvals/${button.dataset.approve}/approve`, { method: "POST", body: {} });
          render();
          showToast("Pedido aprovado.");
        } catch (error) {
          showToast(error.message);
        }
      });
    });

    els.approvalList.querySelectorAll("[data-reject]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          state = await api(`/api/approvals/${button.dataset.reject}/reject`, { method: "POST", body: { note: "Recusado pelo dono" } });
          render();
          showToast("Pedido recusado.");
        } catch (error) {
          showToast(error.message);
        }
      });
    });
    renderApprovalPreview();
  }

  function renderTimeClock() {
    if (!els.timeList) return;
    const entries = (state.timeEntries || []).filter((item) => localDateKey(item.created_at) === todayKey());
    if (!entries.length) {
      els.timeList.innerHTML = emptyHtml();
      return;
    }
    els.timeList.innerHTML = entries.map((item) => `
      <article class="row">
        <div class="row-top">
          <strong>${escapeHtml(item.employee_name)}</strong>
          <span class="tag ${item.type === "entrada" ? "paid" : ""}">${item.type === "entrada" ? "Entrada" : "Saida"}</span>
        </div>
        <span class="muted">${formatDateTime(item.created_at)} - ${escapeHtml(item.verified_by || "verificado")}</span>
      </article>
    `).join("");
  }

  function approvalDiffHtml(item) {
    const before = safeJson(item.before_json);
    const after = safeJson(item.payload_json);
    const rows = approvalRows(item.action_type, before, after);
    if (!rows.length) return "";
    return `
      <div class="approval-compare">
        <div class="compare-col">
          <span>Como esta agora</span>
          ${rows.map((row) => `<p><strong>${escapeHtml(row.label)}:</strong> ${escapeHtml(row.before)}</p>`).join("")}
        </div>
        <div class="compare-col after">
          <span>O que sera alterado</span>
          ${rows.map((row) => `<p><strong>${escapeHtml(row.label)}:</strong> ${escapeHtml(row.after)}</p>`).join("")}
        </div>
      </div>
    `;
  }

  function approvalRows(type, before, after) {
    if (type === "delete_bill") {
      return [
        { label: "Acao", before: "Boleto ativo", after: "Remover boleto" },
        { label: "De quem e", before: before.person || "", after: before.person || "" },
        { label: "Valor", before: money.format(Number(before.amountCents || 0) / 100), after: money.format(Number(before.amountCents || 0) / 100) },
        { label: "Vencimento", before: formatDate(before.dueDate), after: formatDate(before.dueDate) }
      ];
    }
    if (type === "update_movement") {
      return [
        { label: "Tipo", before: movementType(before.type), after: movementType(after.type) },
        { label: "Descricao", before: before.description || "", after: after.description || "" },
        { label: "Valor", before: money.format(Number(before.amountCents || 0) / 100), after: money.format(Number(after.amountCents || 0) / 100) },
        { label: "Lancado por", before: before.operatorName || "", after: before.operatorName || "" }
      ];
    }
    if (type === "update_bill") {
      return [
        { label: "De quem e", before: before.person || "", after: after.person || "" },
        { label: "Valor", before: money.format(Number(before.amountCents || 0) / 100), after: money.format(Number(after.amountCents || 0) / 100) },
        { label: "Vencimento", before: formatDate(before.dueDate), after: formatDate(after.dueDate) },
        { label: "Nao atrasar", before: before.mustNotDelay ? "Sim" : "Nao", after: after.mustNotDelay ? "Sim" : "Nao" },
        { label: "Pedido/OS", before: before.purchaseOrder || "", after: after.purchaseOrder || "" },
        { label: "Empresa", before: before.invoiceCompany || "", after: after.invoiceCompany || "" }
      ];
    }
    return [];
  }

  function movementType(value) {
    return value === "saida" ? "Saida" : "Entrada";
  }

  function renderHistory() {
    const rows = isAdmin()
      ? (state.events || []).map((event) => ({
          at: event.created_at,
          text: `${event.workshop_name || "Admin"} - ${event.text}`,
          detail: event.type
        }))
      : [
          ...(state.sessions || []).map((session) => ({
            at: session.closed_at,
            text: `Caixa aberto por ${session.opened_by_name} e fechado por ${session.closed_by_name}`,
            detail: `Esperado ${money.format(session.expected_amount_cents / 100)}, contado ${money.format(session.counted_amount_cents / 100)}, diferenca ${money.format(session.difference_cents / 100)}`
          })),
          ...(state.events || []).map((event) => ({ at: event.created_at, text: event.text, detail: event.type }))
        ];

    if (!rows.length) {
      els.historyList.innerHTML = emptyHtml();
      return;
    }

    els.historyList.innerHTML = rows.slice(0, 80).map((item) => `
      <article class="history-row">
        <div class="row-top">
          <strong>${escapeHtml(item.text)}</strong>
          <span class="muted">${formatDateTime(item.at)}</span>
        </div>
        <span class="muted">${escapeHtml(item.detail)}</span>
      </article>
    `).join("");
  }

  function renderTeam() {
    const employees = (state.users || []).filter((user) => user.role === "employee" || user.role === "mechanic");
    els.teamList.innerHTML = employees.length ? employees.map(userCard).join("") : emptyHtml();
    renderResetRequests(els.resetRequestList, state.resetRequests || []);
    wireUserActions(els.teamList);
    wireResetActions(els.resetRequestList);
  }

  function renderAdmin() {
    const workshops = state.workshops || [];
    els.adminWorkshopSelect.innerHTML = workshops.map((workshop) => `<option value="${workshop.id}">${escapeHtml(workshop.name)}</option>`).join("");

    els.adminWorkshopList.innerHTML = workshops.length ? workshops.map((workshop) => `
      <article class="admin-row">
        <div class="admin-row-top">
          <div>
            <strong>${escapeHtml(workshop.name)}</strong>
            <div class="muted">${Number(workshop.owners || 0)} donos - ${Number(workshop.employees || 0)} funcionarios - ${Number(workshop.open_bills || 0)} boletos abertos</div>
          </div>
          <span class="tag paid">Ativa</span>
        </div>
        <form class="inline-edit" data-workshop-rename="${workshop.id}">
          <label>Nome da oficina<input name="name" value="${escapeAttribute(workshop.name)}" /></label>
          <button class="small-action" type="submit">Salvar nome</button>
        </form>
      </article>
    `).join("") : emptyHtml();

    els.adminUserList.innerHTML = (state.users || []).length ? (state.users || []).map(userCard).join("") : emptyHtml();
    renderResetRequests(els.adminResetList, state.resetRequests || []);
    renderHistory();

    els.adminWorkshopList.querySelectorAll("[data-workshop-rename]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
          state = await api(`/api/admin/workshops/${form.dataset.workshopRename}`, {
            method: "PATCH",
            body: formObject(form)
          });
          render();
          showToast("Oficina atualizada.");
        } catch (error) {
          showToast(error.message);
        }
      });
    });
    wireUserActions(els.adminUserList);
    wireResetActions(els.adminResetList);
  }

  function renderAdminHistory() {
    renderHistory();
  }

  function userCard(user) {
    return `
      <article class="user-row" data-user-card="${user.id}">
        <div class="row-top">
          <div>
            <strong>${escapeHtml(user.name)}</strong>
            <div class="muted">${escapeHtml(user.username)} - ${escapeHtml(user.email || "")}${user.workshop_name ? ` - ${escapeHtml(user.workshop_name)}` : ""}</div>
          </div>
          <span class="tag ${user.active ? "paid" : "alert"}">${user.role === "owner" ? "Dono" : user.role === "admin" ? "Admin" : user.role === "mechanic" ? "Mecanico" : "Funcionario"}</span>
        </div>
        ${user.role !== "admin" ? `
          <form class="inline-edit" data-user-edit="${user.id}">
            <label>Nome<input name="name" value="${escapeAttribute(user.name)}" /></label>
            <label>Email<input name="email" value="${escapeAttribute(user.email || "")}" /></label>
            <label>Ativo<select name="active"><option value="true" ${user.active ? "selected" : ""}>Sim</option><option value="false" ${!user.active ? "selected" : ""}>Nao</option></select></label>
            <button class="small-action" type="submit">Salvar usuario</button>
          </form>
          <form class="inline-edit" data-user-reset="${user.id}">
            <label>Nova senha<input name="password" placeholder="Deixe vazio para gerar" /></label>
            <button class="small-action" type="submit">Redefinir senha</button>
          </form>
        ` : ""}
      </article>
    `;
  }

  function renderResetRequests(container, requests) {
    container.innerHTML = requests.length ? requests.map((request) => `
      <article class="row">
        <div class="row-top">
          <div>
            <strong>${escapeHtml(request.name)}</strong>
            <div class="muted">${escapeHtml(request.username)} - ${escapeHtml(request.email)}${request.workshop_name ? ` - ${escapeHtml(request.workshop_name)}` : ""}</div>
          </div>
          <span class="tag alert">Pendente</span>
        </div>
        <button class="small-action" type="button" data-resolve-reset="${request.id}">Gerar senha nova</button>
      </article>
    `).join("") : emptyHtml();
  }

  function wireUserActions(container) {
    container.querySelectorAll("[data-user-edit]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const data = formObject(form);
        try {
          state = await api(`/api/users/${form.dataset.userEdit}`, {
            method: "PATCH",
            body: { name: data.name, email: data.email, active: data.active === "true" }
          });
          render();
          showToast("Usuario atualizado.");
        } catch (error) {
          showToast(error.message);
        }
      });
    });

    container.querySelectorAll("[data-user-reset]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
          const result = await api(`/api/users/${form.dataset.userReset}/reset-password`, {
            method: "POST",
            body: formObject(form)
          });
          state = result;
          temporaryNotice = result.temporaryPassword ? `Senha temporaria: ${result.temporaryPassword}` : "";
          render();
          showToast(temporaryNotice || "Senha redefinida.", 9000);
        } catch (error) {
          showToast(error.message);
        }
      });
    });
  }

  function wireResetActions(container) {
    container.querySelectorAll("[data-resolve-reset]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          const result = await api(`/api/password-reset/requests/${button.dataset.resolveReset}/resolve`, { method: "POST", body: {} });
          state = result;
          temporaryNotice = result.temporaryPassword ? `Senha temporaria: ${result.temporaryPassword}` : "";
          render();
          showToast(temporaryNotice || "Pedido resolvido.", 9000);
        } catch (error) {
          showToast(error.message);
        }
      });
    });
  }

  async function onOpenCash(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = formObject(form);
    try {
      state = await api("/api/cash/open", {
        method: "POST",
        body: {
          openingAmountCents: toCents(data.amount),
          note: data.note
        }
      });
      form.reset();
      render();
      showToast("Caixa aberto.");
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onSaveMovement(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = formObject(form);
    try {
      state = await api("/api/cash/movement", {
        method: "POST",
        body: { type: data.type, description: data.description, amountCents: toCents(data.amount) }
      });
      form.reset();
      render();
      showToast("Movimento salvo.");
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onCloseCash(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = formObject(form);
    const count = getCountDetails();
    try {
      state = await api("/api/cash/close", {
        method: "POST",
        body: {
          countedAmountCents: count.total,
          countDetails: count.details
        }
      });
      form.reset();
      form.querySelectorAll('input[type="number"]').forEach((input) => {
        input.value = 0;
      });
      form.elements.coins.value = "0,00";
      render();
      showToast("Fechamento salvo.");
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onSaveBill(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = formObject(form);
    try {
      state = await api("/api/bills", {
        method: "POST",
        body: {
          person: data.person,
          dueDate: data.dueDate,
          amountCents: toCents(data.amount),
          dateOk: data.dateOk === "sim",
          mustNotDelay: data.mustNotDelay === "sim",
          note: data.note,
          invoiceKey: data.invoiceKey,
          invoiceCompany: data.invoiceCompany,
          purchaseOrder: data.purchaseOrder,
          danfeUrl: data.danfeUrl
        }
      });
      form.reset();
      render();
      showToast("Boleto salvo.");
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onClockTime(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = formObject(form);
    try {
      state = await api("/api/time-clock", {
        method: "POST",
        body: { type: data.type, password: data.password, note: data.note }
      });
      form.reset();
      render();
      showToast("Ponto registrado.");
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onRestoreBackup(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = formObject(form);
    const file = form.elements.backupFile.files[0];
    if (!file) return;
    try {
      const backup = JSON.parse(await file.text());
      state = await api("/api/backup/restore", {
        method: "POST",
        body: { backup, confirm: data.confirm }
      });
      form.reset();
      render();
      showToast("Backup restaurado.");
    } catch (error) {
      showToast(error.message || "Arquivo de backup invalido.");
    }
  }

  async function onCreateTeamUser(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = formObject(form);
    try {
      const result = await api("/api/users", { method: "POST", body: data });
      state = result;
      temporaryNotice = result.temporaryPassword ? `Senha temporaria: ${result.temporaryPassword}` : "";
      form.reset();
      render();
      showToast(temporaryNotice || "Funcionario criado.", 9000);
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onCreateWorkshop(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const result = await api("/api/admin/workshops", { method: "POST", body: formObject(form) });
      state = result;
      temporaryNotice = result.temporaryPassword ? `Senha temporaria: ${result.temporaryPassword}` : "";
      form.reset();
      render();
      showToast(temporaryNotice || "Oficina criada.", 9000);
    } catch (error) {
      showToast(error.message);
    }
  }

  async function onCreateAdminUser(event) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const result = await api("/api/users", { method: "POST", body: formObject(form) });
      state = result;
      temporaryNotice = result.temporaryPassword ? `Senha temporaria: ${result.temporaryPassword}` : "";
      form.reset();
      render();
      showToast(temporaryNotice || "Usuario criado.", 9000);
    } catch (error) {
      showToast(error.message);
    }
  }

  function switchView(viewId) {
    if (isAdmin() && !["dashboard", "historico", "admin"].includes(viewId)) return;
    if (!isAdmin() && viewId === "admin") return;
    if (!isOwner() && !isAdmin() && ["equipe", "aprovacoes", "dados"].includes(viewId)) return;
    if (isMechanic() && !["ponto", "historico"].includes(viewId)) viewId = "ponto";
    if (isEmployee() && viewId === "aprovacoes") return;
    document.querySelectorAll(".view").forEach((view) => view.classList.toggle("is-visible", view.id === viewId));
    document.querySelectorAll(".tab").forEach((tab) => tab.classList.toggle("is-active", tab.dataset.view === viewId));
    const tab = document.querySelector(`[data-view="${viewId}"]`);
    els.pageTitle.textContent = tab ? tab.textContent : "Resumo";
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateCountPreview() {
    els.countPreview.textContent = money.format(getCountDetails().total / 100);
  }

  function getCountDetails() {
    const details = formObject(els.closeForm);
    const values = [["n200", 20000], ["n100", 10000], ["n50", 5000], ["n20", 2000], ["n10", 1000], ["n5", 500], ["n2", 200]];
    const notes = values.reduce((total, [name, value]) => total + (Number(details[name]) || 0) * value, 0);
    return { total: notes + toCents(details.coins || "0"), details };
  }

  function expectedCash(cashSession, movements) {
    return movements.reduce((total, item) => total + (item.type === "entrada" ? item.amount_cents : -item.amount_cents), cashSession.opening_amount_cents);
  }

  function invoiceSummary(bill) {
    const parts = [];
    if (bill.purchase_order) parts.push(`Pedido/nota: ${bill.purchase_order}`);
    if (bill.invoice_company) parts.push(`Empresa: ${bill.invoice_company}`);
    if (bill.invoice_key) parts.push(`Chave final ${String(bill.invoice_key).slice(-8)}`);
    if (bill.invoice_status) parts.push(bill.invoice_status);
    return parts.length ? parts.join(" - ") : "Sem nota/DANFE vinculada";
  }

  function billUrgent(bill) {
    return bill.status === "aberto" && bill.due_date <= todayKey();
  }

  async function api(path, options = {}) {
    const config = { method: options.method || "GET", credentials: "same-origin", headers: {} };
    if (options.body !== undefined) {
      config.headers["content-type"] = "application/json";
      config.body = JSON.stringify(options.body);
    }
    const response = await fetch(path, config);
    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json") ? await response.json() : {};
    if (response.status === 401) {
      showLogin();
    }
    if (!response.ok) throw new Error(data.error || "Nao foi possivel concluir.");
    return data;
  }

  function isAdmin() {
    return currentUser && currentUser.role === "admin";
  }

  function isOwner() {
    return currentUser && currentUser.role === "owner";
  }

  function isEmployee() {
    return currentUser && currentUser.role === "employee";
  }

  function isMechanic() {
    return currentUser && currentUser.role === "mechanic";
  }

  function startPolling() {
    stopPolling();
    refreshTimer = window.setInterval(async () => {
      if (!currentUser || document.hidden) return;
      try {
        await loadState();
        render();
      } catch (error) {
        stopPolling();
      }
    }, 15000);
  }

  function stopPolling() {
    if (refreshTimer) window.clearInterval(refreshTimer);
    refreshTimer = null;
  }

  function formObject(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function toCents(value) {
    let text = String(value || "0").trim().replace(/[^\d,.-]/g, "");
    if (text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
    const number = Number(text);
    return Number.isFinite(number) ? Math.round(number * 100) : 0;
  }

  function moneyValue(cents) {
    return (Number(cents || 0) / 100).toFixed(2).replace(".", ",");
  }

  function formatDate(value) {
    if (!value) return "";
    return new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR");
  }

  function formatDateTime(value) {
    if (!value) return "";
    return new Date(value).toLocaleString("pt-BR");
  }

  function todayKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }

  function localDateKey(value) {
    if (!value) return "";
    const date = new Date(value);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function showToast(message, timeout = 2800) {
    els.toast.textContent = message;
    els.toast.classList.add("show");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => els.toast.classList.remove("show"), timeout);
  }

  function emptyHtml() {
    return document.querySelector("#emptyTemplate").innerHTML;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function escapeAttribute(value) {
    return escapeHtml(value).replace(/`/g, "&#096;");
  }

  function safeJson(value) {
    try {
      return value ? JSON.parse(value) : {};
    } catch (error) {
      return {};
    }
  }
})();
