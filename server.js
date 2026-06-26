const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const appRoot = __dirname;
const publicDir = path.join(appRoot, "public");
const dataDir = process.env.DATA_DIR || path.join(appRoot, "data");
const dbPath = path.join(dataDir, "caixa-oficina.db");
const credentialsPath = path.join(dataDir, "credenciais-iniciais.txt");
const port = Number(process.env.PORT || 8080);
const cookieSecure = process.env.COOKIE_SECURE === "true";
const sessionDays = 7;
const requestLimitBytes = 20_000_000;
const loginAttempts = new Map();
const localTimeZone = "America/Sao_Paulo";

fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA journal_mode = WAL;");

initDatabase();
seedInitialAccounts();
ensureDemoStaff();

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: "Erro interno do servidor." });
  }
});

let activePort = port;
server.on("error", (error) => {
  if (error.code === "EADDRINUSE" && !process.env.PORT && activePort < 8090) {
    activePort += 1;
    server.listen(activePort);
    return;
  }
  throw error;
});

server.on("listening", () => {
  console.log(`Caixa da Oficina rodando em http://127.0.0.1:${activePort}`);
  console.log(`Banco de dados: ${dbPath}`);
  if (fs.existsSync(credentialsPath)) {
    console.log(`Credenciais iniciais: ${credentialsPath}`);
  }
});

server.listen(activePort);

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workshops (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workshop_id INTEGER,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'employee',
      requires_password_change INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workshop_id) REFERENCES workshops(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cash_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workshop_id INTEGER NOT NULL,
      opened_by_user_id INTEGER NOT NULL,
      opened_by_name TEXT NOT NULL,
      opened_at TEXT NOT NULL,
      opening_amount_cents INTEGER NOT NULL,
      note TEXT,
      open_approved_by_user_id INTEGER,
      open_approved_by_name TEXT,
      closed_by_user_id INTEGER,
      closed_by_name TEXT,
      closed_at TEXT,
      close_approved_by_user_id INTEGER,
      close_approved_by_name TEXT,
      expected_amount_cents INTEGER,
      counted_amount_cents INTEGER,
      difference_cents INTEGER,
      count_details TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      FOREIGN KEY (workshop_id) REFERENCES workshops(id) ON DELETE CASCADE,
      FOREIGN KEY (opened_by_user_id) REFERENCES users(id),
      FOREIGN KEY (closed_by_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS cash_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workshop_id INTEGER NOT NULL,
      cash_session_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      operator_user_id INTEGER NOT NULL,
      operator_name TEXT NOT NULL,
      approved_by_user_id INTEGER,
      approved_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT,
      FOREIGN KEY (workshop_id) REFERENCES workshops(id) ON DELETE CASCADE,
      FOREIGN KEY (cash_session_id) REFERENCES cash_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (operator_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workshop_id INTEGER NOT NULL,
      person TEXT NOT NULL,
      due_date TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      checked_by_user_id INTEGER NOT NULL,
      checked_by_name TEXT NOT NULL,
      date_ok INTEGER NOT NULL,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'aberto',
      created_at TEXT NOT NULL,
      updated_at TEXT,
      paid_at TEXT,
      deleted_at TEXT,
      deleted_by_name TEXT,
      delete_approved_by_name TEXT,
      FOREIGN KEY (workshop_id) REFERENCES workshops(id) ON DELETE CASCADE,
      FOREIGN KEY (checked_by_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workshop_id INTEGER,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workshop_id) REFERENCES workshops(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      workshop_id INTEGER,
      email TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      requested_at TEXT NOT NULL,
      resolved_at TEXT,
      resolved_by_user_id INTEGER,
      temporary_password TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (workshop_id) REFERENCES workshops(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS approval_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workshop_id INTEGER NOT NULL,
      action_type TEXT NOT NULL,
      target_id INTEGER,
      payload_json TEXT NOT NULL,
      before_json TEXT,
      summary TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      requested_by_user_id INTEGER NOT NULL,
      requested_by_name TEXT NOT NULL,
      approved_by_user_id INTEGER,
      approved_by_name TEXT,
      rejection_note TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (workshop_id) REFERENCES workshops(id) ON DELETE CASCADE,
      FOREIGN KEY (requested_by_user_id) REFERENCES users(id),
      FOREIGN KEY (approved_by_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workshop_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      employee_name TEXT NOT NULL,
      type TEXT NOT NULL,
      verified_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      note TEXT,
      FOREIGN KEY (workshop_id) REFERENCES workshops(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
  `);

  ensureColumn("users", "email", "TEXT");
  ensureColumn("users", "active", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn("cash_sessions", "open_approved_by_user_id", "INTEGER");
  ensureColumn("cash_sessions", "open_approved_by_name", "TEXT");
  ensureColumn("cash_sessions", "close_approved_by_user_id", "INTEGER");
  ensureColumn("cash_sessions", "close_approved_by_name", "TEXT");
  ensureColumn("cash_movements", "approved_by_user_id", "INTEGER");
  ensureColumn("cash_movements", "approved_by_name", "TEXT");
  ensureColumn("cash_movements", "updated_at", "TEXT");
  ensureColumn("bills", "updated_at", "TEXT");
  ensureColumn("bills", "deleted_at", "TEXT");
  ensureColumn("bills", "deleted_by_name", "TEXT");
  ensureColumn("bills", "delete_approved_by_name", "TEXT");
  ensureColumn("bills", "must_not_delay", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("bills", "source", "TEXT");
  ensureColumn("bills", "invoice_key", "TEXT");
  ensureColumn("bills", "invoice_company", "TEXT");
  ensureColumn("bills", "purchase_order", "TEXT");
  ensureColumn("bills", "danfe_url", "TEXT");
  ensureColumn("bills", "invoice_status", "TEXT");
  ensureColumn("bills", "invoice_last_lookup", "TEXT");
  ensureColumn("approval_requests", "before_json", "TEXT");
  db.prepare("UPDATE users SET role = 'owner' WHERE role = 'workshop'").run();
}

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function seedInitialAccounts() {
  const existing = db.prepare("SELECT COUNT(*) AS total FROM users").get().total;
  if (existing > 0) return;

  const credentials = [];

  createUser({
    name: "Administrador",
    username: "admin",
    email: "admin@caixa.local",
    password: "2389778",
    role: "admin",
    workshopId: null,
    requiresChange: false
  });
  credentials.push(["Administrador", "admin", "2389778", "admin@caixa.local"]);

  const rubianId = createWorkshop("Rubian Motos");
  createUser({
    name: "Dono Rubian",
    username: "rubian",
    email: "rubian@teste.local",
    password: "12345678",
    role: "owner",
    workshopId: rubianId,
    requiresChange: false
  });
  credentials.push(["Rubian Motos - dono", "rubian", "12345678", "rubian@teste.local"]);

  const arthurId = createWorkshop("Arthur Motos");
  createUser({
    name: "Arthur",
    username: "arthur",
    email: "arthur@teste.local",
    password: "12345678",
    role: "owner",
    workshopId: arthurId,
    requiresChange: false
  });
  credentials.push(["Arthur Motos - dono", "arthur", "12345678", "arthur@teste.local"]);

  const salvianosId = createWorkshop("Salvianos Motos");
  [
    ["Salviano", "salviano", "owner", "salviano@teste.local"],
    ["Lucas", "lucas", "employee", "lucas@teste.local"],
    ["João", "joao", "employee", "joao@teste.local"],
    ["Juan", "juan", "employee", "juan@teste.local"],
    ["Branco", "branco", "mechanic", "branco@teste.local"],
    ["Patrick", "patrick", "mechanic", "patrick@teste.local"],
    ["Ze", "ze", "mechanic", "ze@teste.local"]
  ].forEach(([name, username, role, email]) => {
    createUser({
      name,
      username,
      email,
      password: "12345678",
      role,
      workshopId: salvianosId,
      requiresChange: false
    });
    credentials.push([`Salvianos Motos - ${name}`, username, "12345678", email]);
  });

  const espacoId = createWorkshop("Espaço Auto Center");
  createUser({
    name: "Dono Espaço",
    username: "espaco",
    email: "espaco@teste.local",
    password: "12345678",
    role: "owner",
    workshopId: espacoId,
    requiresChange: false
  });
  credentials.push(["Espaco Auto Center - dono", "espaco", "12345678", "espaco@teste.local"]);

  const lines = [
    "CREDENCIAIS INICIAIS - CAIXA DA OFICINA",
    "",
    "Troque as senhas antes de colocar o sistema em producao.",
    "",
    ...credentials.map(([name, username, password, email]) => `${name}\nUsuario: ${username}\nSenha: ${password}\nEmail: ${email}\n`)
  ];
  fs.writeFileSync(credentialsPath, lines.join("\n"), "utf8");
}

function ensureDemoStaff() {
  const salvianos = db.prepare("SELECT id FROM workshops WHERE lower(name) = lower(?)").get("Salvianos Motos");
  if (!salvianos) return;
  [
    ["Branco", "branco", "mechanic", "branco@teste.local"],
    ["Patrick", "patrick", "mechanic", "patrick@teste.local"],
    ["Ze", "ze", "mechanic", "ze@teste.local"]
  ].forEach(([name, username, role, email]) => {
    const existing = db.prepare("SELECT id FROM users WHERE lower(username) = ?").get(username);
    if (!existing) {
      createUser({ name, username, email, password: "12345678", role, workshopId: salvianos.id, requiresChange: false });
    }
  });
}

function createWorkshop(name) {
  const slug = uniqueSlug(name);
  const result = db.prepare("INSERT INTO workshops (name, slug, created_at) VALUES (?, ?, ?)")
    .run(name, slug, timestamp());
  return Number(result.lastInsertRowid);
}

function createUser({ name, username, email, password, role, workshopId, requiresChange = false }) {
  const passwordData = hashPassword(password);
  const result = db.prepare(`
    INSERT INTO users (workshop_id, name, username, email, password_hash, password_salt, role, requires_password_change, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(workshopId, clean(name), clean(username).toLowerCase(), clean(email), passwordData.hash, passwordData.salt, role, requiresChange ? 1 : 0, timestamp());
  return Number(result.lastInsertRowid);
}

function uniqueSlug(value) {
  const base = slugify(value) || `oficina-${Date.now()}`;
  let slug = base;
  let index = 2;
  while (db.prepare("SELECT id FROM workshops WHERE slug = ?").get(slug)) {
    slug = `${base}-${index}`;
    index += 1;
  }
  return slug;
}

function handleApi(req, res, url) {
  const pathname = url.pathname;
  const method = req.method || "GET";

  if (["POST", "PATCH", "DELETE"].includes(method) && !isSameOriginRequest(req)) {
    sendJson(res, 403, { error: "Acesso bloqueado por seguranca." });
    return;
  }

  if (pathname === "/api/login" && method === "POST") {
    readJson(req, (body) => login(req, res, body));
    return;
  }

  if (pathname === "/api/password-reset/request" && method === "POST") {
    readJson(req, (body) => requestPasswordReset(res, body));
    return;
  }

  const user = getCurrentUser(req);

  if (pathname === "/api/me" && method === "GET") {
    sendJson(res, 200, { user: publicUser(user) });
    return;
  }

  if (!user) {
    sendJson(res, 401, { error: "Faca login para continuar." });
    return;
  }

  if (pathname === "/api/logout" && method === "POST") {
    logout(req, res);
    return;
  }

  if (pathname === "/api/change-password" && method === "POST") {
    readJson(req, (body) => changePassword(res, user, body));
    return;
  }

  if (user.requires_password_change) {
    sendJson(res, 403, { error: "Troque a senha antes de continuar.", code: "PASSWORD_CHANGE_REQUIRED" });
    return;
  }

  if (pathname === "/api/state" && method === "GET") {
    sendJson(res, 200, getStateForUser(user));
    return;
  }

  if (pathname === "/api/time-clock" && method === "POST") {
    requireWorkshop(res, user, () => readJson(req, (body) => clockTime(res, user, body)));
    return;
  }

  const approvalMatch = pathname.match(/^\/api\/approvals\/(\d+)\/(approve|reject)$/);
  if (approvalMatch && method === "POST") {
    requireOwnerOrAdmin(res, user, () => readJson(req, (body) => resolveApproval(res, user, Number(approvalMatch[1]), approvalMatch[2], body)));
    return;
  }

  if (pathname === "/api/cash/open" && method === "POST") {
    requireCashAccess(res, user, () => readJson(req, (body) => openCash(res, user, body)));
    return;
  }

  if (pathname === "/api/cash/movement" && method === "POST") {
    requireCashAccess(res, user, () => readJson(req, (body) => saveMovement(res, user, body)));
    return;
  }

  const movementMatch = pathname.match(/^\/api\/cash\/movements\/(\d+)$/);
  if (movementMatch && method === "PATCH") {
    requireCashAccess(res, user, () => readJson(req, (body) => updateMovement(res, user, Number(movementMatch[1]), body)));
    return;
  }

  if (pathname === "/api/cash/close" && method === "POST") {
    requireCashAccess(res, user, () => readJson(req, (body) => closeCash(res, user, body)));
    return;
  }

  if (pathname === "/api/bills" && method === "POST") {
    requireCashAccess(res, user, () => readJson(req, (body) => saveBill(res, user, body)));
    return;
  }

  const billMatch = pathname.match(/^\/api\/bills\/(\d+)$/);
  if (billMatch && method === "PATCH") {
    requireCashAccess(res, user, () => readJson(req, (body) => updateBill(res, user, Number(billMatch[1]), body)));
    return;
  }

  if (billMatch && method === "DELETE") {
    requireCashAccess(res, user, () => readJson(req, (body) => deleteBill(res, user, Number(billMatch[1]), body)));
    return;
  }

  const toggleBillMatch = pathname.match(/^\/api\/bills\/(\d+)\/toggle$/);
  if (toggleBillMatch && method === "POST") {
    requireCashAccess(res, user, () => toggleBill(res, user, Number(toggleBillMatch[1])));
    return;
  }

  const lookupBillInvoiceMatch = pathname.match(/^\/api\/bills\/(\d+)\/invoice-lookup$/);
  if (lookupBillInvoiceMatch && method === "POST") {
    requireCashAccess(res, user, () => lookupBillInvoice(res, user, Number(lookupBillInvoiceMatch[1])));
    return;
  }

  if (pathname === "/api/users" && method === "POST") {
    requireOwnerOrAdmin(res, user, () => readJson(req, (body) => createPanelUser(res, user, body)));
    return;
  }

  const resetUserMatch = pathname.match(/^\/api\/users\/(\d+)\/reset-password$/);
  if (resetUserMatch && method === "POST") {
    requireOwnerOrAdmin(res, user, () => readJson(req, (body) => resetUserPassword(res, user, Number(resetUserMatch[1]), body)));
    return;
  }

  const updateUserMatch = pathname.match(/^\/api\/users\/(\d+)$/);
  if (updateUserMatch && method === "PATCH") {
    requireOwnerOrAdmin(res, user, () => readJson(req, (body) => updatePanelUser(res, user, Number(updateUserMatch[1]), body)));
    return;
  }

  const resolveRequestMatch = pathname.match(/^\/api\/password-reset\/requests\/(\d+)\/resolve$/);
  if (resolveRequestMatch && method === "POST") {
    requireOwnerOrAdmin(res, user, () => resolvePasswordReset(res, user, Number(resolveRequestMatch[1])));
    return;
  }

  if (pathname === "/api/admin/workshops" && method === "POST") {
    requireAdmin(res, user, () => readJson(req, (body) => createWorkshopLogin(res, body)));
    return;
  }

  const adminWorkshopMatch = pathname.match(/^\/api\/admin\/workshops\/(\d+)$/);
  if (adminWorkshopMatch && method === "PATCH") {
    requireAdmin(res, user, () => readJson(req, (body) => renameWorkshop(res, Number(adminWorkshopMatch[1]), body)));
    return;
  }

  if (pathname === "/api/backup" && method === "GET") {
    requireOwnerOrAdmin(res, user, () => exportBackup(res, user));
    return;
  }

  if (pathname === "/api/backup/restore" && method === "POST") {
    requireOwnerOrAdmin(res, user, () => readJson(req, (body) => restoreBackup(res, user, body)));
    return;
  }

  if (pathname === "/api/export" && method === "GET") {
    requireWorkshop(res, user, () => exportPdfReport(res, user, url.searchParams.get("date")));
    return;
  }

  sendJson(res, 404, { error: "Rota nao encontrada." });
}

function login(req, res, body) {
  const clientKey = getClientKey(req);
  const attempt = loginAttempts.get(clientKey);
  if (attempt && attempt.blockUntil > Date.now()) {
    sendJson(res, 429, { error: "Muitas tentativas. Aguarde alguns minutos e tente de novo." });
    return;
  }

  const username = clean(body.username).toLowerCase();
  const password = String(body.password || "");
  const user = db.prepare(`
    SELECT users.*, workshops.name AS workshop_name
    FROM users
    LEFT JOIN workshops ON workshops.id = users.workshop_id
    WHERE lower(users.username) = ? AND users.active = 1
  `).get(username);

  if (!user || !verifyPassword(password, user.password_salt, user.password_hash)) {
    registerBadLogin(clientKey);
    sendJson(res, 401, { error: "Usuario ou senha incorretos." });
    return;
  }

  loginAttempts.delete(clientKey);

  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + sessionDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString());
  db.prepare("INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(user.id, hashToken(token), expires, timestamp());

  setCookie(res, token);
  if (user.workshop_id) {
    addEvent(user, "login", `${user.name} entrou no sistema`);
  }
  sendJson(res, 200, { user: publicUser(user) });
}

function logout(req, res) {
  const token = parseCookies(req).co_session;
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
  clearCookie(res);
  sendJson(res, 200, { ok: true });
}

function changePassword(res, user, body) {
  const currentPassword = String(body.currentPassword || "");
  const newPassword = String(body.newPassword || "");
  const current = db.prepare("SELECT * FROM users WHERE id = ?").get(user.id);

  if (!verifyPassword(currentPassword, current.password_salt, current.password_hash)) {
    sendJson(res, 400, { error: "Senha atual incorreta." });
    return;
  }
  if (newPassword.length < 7) {
    sendJson(res, 400, { error: "A nova senha precisa ter pelo menos 7 caracteres." });
    return;
  }

  const passwordData = hashPassword(newPassword);
  db.prepare("UPDATE users SET password_hash = ?, password_salt = ?, requires_password_change = 0 WHERE id = ?")
    .run(passwordData.hash, passwordData.salt, user.id);
  sendJson(res, 200, { ok: true });
}

function requestPasswordReset(res, body) {
  const username = clean(body.username).toLowerCase();
  const email = clean(body.email).toLowerCase();
  const user = db.prepare("SELECT * FROM users WHERE lower(username) = ? AND lower(email) = ? AND active = 1").get(username, email);
  if (user) {
    const pending = db.prepare("SELECT id FROM password_reset_requests WHERE user_id = ? AND status = 'pending'").get(user.id);
    if (!pending) {
      db.prepare(`
        INSERT INTO password_reset_requests (user_id, workshop_id, email, status, requested_at)
        VALUES (?, ?, ?, 'pending', ?)
      `).run(user.id, user.workshop_id, email, timestamp());
    }
  }
  sendJson(res, 200, {
    ok: true,
    message: "Se usuario e email estiverem corretos, o pedido aparece para o dono da oficina ou admin."
  });
}

function getStateForUser(user) {
  if (user.role === "admin") return getAdminState(user);
  return getWorkshopState(user);
}

function getWorkshopState(user) {
  const workshopId = user.workshop_id;
  const canSeeFinance = user.role === "owner" || user.role === "employee";
  const currentCash = canSeeFinance ? db.prepare(`
    SELECT * FROM cash_sessions
    WHERE workshop_id = ? AND status = 'open'
    ORDER BY id DESC LIMIT 1
  `).get(workshopId) || null : null;

  const movements = currentCash
    ? db.prepare("SELECT * FROM cash_movements WHERE cash_session_id = ? ORDER BY id DESC").all(currentCash.id)
    : [];

  const bills = canSeeFinance ? db.prepare("SELECT * FROM bills WHERE workshop_id = ? AND deleted_at IS NULL ORDER BY due_date ASC, id DESC").all(workshopId) : [];
  const sessions = canSeeFinance ? db.prepare("SELECT * FROM cash_sessions WHERE workshop_id = ? AND status = 'closed' ORDER BY id DESC LIMIT 40").all(workshopId) : [];
  const events = user.role === "mechanic"
    ? db.prepare("SELECT * FROM events WHERE workshop_id = ? AND user_id = ? ORDER BY id DESC LIMIT 60").all(workshopId, user.id)
    : db.prepare("SELECT * FROM events WHERE workshop_id = ? ORDER BY id DESC LIMIT 150").all(workshopId);
  const users = canManageUsers(user)
    ? db.prepare("SELECT id, name, username, email, role, active, requires_password_change, created_at FROM users WHERE workshop_id = ? ORDER BY role DESC, name").all(workshopId)
    : [];
  const resetRequests = canManageUsers(user)
    ? db.prepare(`
        SELECT password_reset_requests.*, users.name, users.username
        FROM password_reset_requests
        JOIN users ON users.id = password_reset_requests.user_id
        WHERE password_reset_requests.workshop_id = ? AND password_reset_requests.status = 'pending'
        ORDER BY password_reset_requests.id DESC
      `).all(workshopId)
    : [];
  const approvalRequests = canManageUsers(user)
    ? db.prepare(`
        SELECT *
        FROM approval_requests
        WHERE workshop_id = ? AND status = 'pending'
        ORDER BY id DESC
      `).all(workshopId)
    : db.prepare(`
        SELECT *
        FROM approval_requests
        WHERE requested_by_user_id = ?
        ORDER BY id DESC LIMIT 30
      `).all(user.id);
  const timeEntries = canManageUsers(user)
    ? db.prepare(`
        SELECT time_entries.*, users.username, users.role
        FROM time_entries
        JOIN users ON users.id = time_entries.user_id
        WHERE time_entries.workshop_id = ?
        ORDER BY time_entries.id DESC LIMIT 160
      `).all(workshopId)
    : db.prepare(`
        SELECT time_entries.*, users.username, users.role
        FROM time_entries
        JOIN users ON users.id = time_entries.user_id
        WHERE time_entries.user_id = ?
        ORDER BY time_entries.id DESC LIMIT 60
      `).all(user.id);

  return {
    user: publicUser(user),
    workshop: { id: user.workshop_id, name: user.workshop_name },
    currentCash,
    movements,
    bills,
    sessions,
    events,
    users,
    resetRequests,
    approvalRequests,
    timeEntries,
    today: todayKey()
  };
}

function getAdminState(user) {
  const workshops = db.prepare(`
    SELECT workshops.*,
      (SELECT COUNT(*) FROM users WHERE users.workshop_id = workshops.id AND users.role = 'owner') AS owners,
      (SELECT COUNT(*) FROM users WHERE users.workshop_id = workshops.id AND users.role IN ('employee', 'mechanic')) AS employees,
      (SELECT COUNT(*) FROM bills WHERE bills.workshop_id = workshops.id AND bills.status = 'aberto' AND bills.deleted_at IS NULL) AS open_bills
    FROM workshops
    ORDER BY workshops.name
  `).all();

  const users = db.prepare(`
    SELECT users.id, users.name, users.username, users.email, users.role, users.active,
           users.requires_password_change, users.workshop_id, workshops.name AS workshop_name
    FROM users
    LEFT JOIN workshops ON workshops.id = users.workshop_id
    ORDER BY workshops.name, users.role DESC, users.name
  `).all();

  const resetRequests = db.prepare(`
    SELECT password_reset_requests.*, users.name, users.username, workshops.name AS workshop_name
    FROM password_reset_requests
    JOIN users ON users.id = password_reset_requests.user_id
    LEFT JOIN workshops ON workshops.id = password_reset_requests.workshop_id
    WHERE password_reset_requests.status = 'pending'
    ORDER BY password_reset_requests.id DESC
  `).all();

  const events = db.prepare(`
    SELECT events.*, workshops.name AS workshop_name, users.name AS user_name
    FROM events
    LEFT JOIN workshops ON workshops.id = events.workshop_id
    JOIN users ON users.id = events.user_id
    ORDER BY events.id DESC LIMIT 120
  `).all();

  const approvalRequests = db.prepare(`
    SELECT approval_requests.*, workshops.name AS workshop_name
    FROM approval_requests
    LEFT JOIN workshops ON workshops.id = approval_requests.workshop_id
    WHERE approval_requests.status = 'pending'
    ORDER BY approval_requests.id DESC LIMIT 100
  `).all();

  const timeEntries = db.prepare(`
    SELECT time_entries.*, workshops.name AS workshop_name, users.username, users.role
    FROM time_entries
    LEFT JOIN workshops ON workshops.id = time_entries.workshop_id
    JOIN users ON users.id = time_entries.user_id
    ORDER BY time_entries.id DESC LIMIT 160
  `).all();

  return { user: publicUser(user), workshops, users, resetRequests, events, approvalRequests, timeEntries, today: todayKey() };
}

function openCash(res, user, body) {
  const existing = db.prepare("SELECT id FROM cash_sessions WHERE workshop_id = ? AND status = 'open'").get(user.workshop_id);
  if (existing) {
    sendJson(res, 400, { error: "Ja existe um caixa aberto para esta oficina." });
    return;
  }

  const amount = cents(body.openingAmountCents);
  if (amount < 0) {
    sendJson(res, 400, { error: "O valor inicial nao pode ser negativo." });
    return;
  }

  db.prepare(`
    INSERT INTO cash_sessions (
      workshop_id, opened_by_user_id, opened_by_name, opened_at, opening_amount_cents, note,
      open_approved_by_user_id, open_approved_by_name, status
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')
  `).run(
    user.workshop_id,
    user.id,
    user.name,
    timestamp(),
    amount,
    clean(body.note),
    null,
    null
  );
  addEvent(user, "abertura", `Caixa aberto por ${user.name}`);
  sendJson(res, 200, getWorkshopState(user));
}

function saveMovement(res, user, body) {
  const currentCash = db.prepare("SELECT * FROM cash_sessions WHERE workshop_id = ? AND status = 'open'").get(user.workshop_id);
  if (!currentCash) {
    sendJson(res, 400, { error: "Abra o caixa antes de registrar movimentos." });
    return;
  }

  const type = body.type === "saida" ? "saida" : "entrada";
  const description = clean(body.description);
  const amount = cents(body.amountCents);
  if (!description || amount <= 0) {
    sendJson(res, 400, { error: "Informe descricao e valor do movimento." });
    return;
  }

  db.prepare(`
    INSERT INTO cash_movements (workshop_id, cash_session_id, type, description, amount_cents, operator_user_id, operator_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(user.workshop_id, currentCash.id, type, description, amount, user.id, user.name, timestamp());
  addEvent(user, "movimento", `${description} registrado por ${user.name}`);
  sendJson(res, 200, getWorkshopState(user));
}

function updateMovement(res, user, movementId, body) {
  const movement = db.prepare("SELECT * FROM cash_movements WHERE id = ? AND workshop_id = ?").get(movementId, user.workshop_id);
  if (!movement) {
    sendJson(res, 404, { error: "Movimento nao encontrado." });
    return;
  }

  const type = body.type === "saida" ? "saida" : "entrada";
  const description = clean(body.description);
  const amount = cents(body.amountCents);
  if (!description || amount <= 0) {
    sendJson(res, 400, { error: "Informe descricao e valor do movimento." });
    return;
  }

  if (needsPanelApproval(user)) {
    createApprovalRequest(res, user, {
      actionType: "update_movement",
      targetId: movementId,
      before: movementSnapshot(movement),
      payload: { type, description, amountCents: amount },
      summary: `Editar movimento "${movement.description}" para ${description} (${moneyText(amount)})`
    });
    return;
  }

  applyMovementUpdate(user.workshop_id, movementId, { type, description, amountCents: amount }, null);
  addEvent(user, "movimento", `Movimento editado por ${user.name}`);
  sendJson(res, 200, getWorkshopState(user));
}

function closeCash(res, user, body) {
  const currentCash = db.prepare("SELECT * FROM cash_sessions WHERE workshop_id = ? AND status = 'open'").get(user.workshop_id);
  if (!currentCash) {
    sendJson(res, 400, { error: "Nao existe caixa aberto para fechar." });
    return;
  }

  const counted = cents(body.countedAmountCents);
  const expected = calculateExpected(currentCash.id, currentCash.opening_amount_cents);
  const difference = counted - expected;
  db.prepare(`
    UPDATE cash_sessions
    SET closed_by_user_id = ?, closed_by_name = ?, closed_at = ?, close_approved_by_user_id = ?,
        close_approved_by_name = ?, expected_amount_cents = ?, counted_amount_cents = ?,
        difference_cents = ?, count_details = ?, status = 'closed'
    WHERE id = ?
  `).run(
    user.id,
    user.name,
    timestamp(),
    null,
    null,
    expected,
    counted,
    difference,
    JSON.stringify(body.countDetails || {}),
    currentCash.id
  );
  addEvent(user, "fechamento", `Caixa fechado por ${user.name}`);
  sendJson(res, 200, getWorkshopState(user));
}

function calculateExpected(cashSessionId, openingAmount) {
  const rows = db.prepare("SELECT type, amount_cents FROM cash_movements WHERE cash_session_id = ?").all(cashSessionId);
  return rows.reduce((total, row) => total + (row.type === "entrada" ? row.amount_cents : -row.amount_cents), openingAmount);
}

function saveBill(res, user, body) {
  const person = clean(body.person);
  const dueDate = clean(body.dueDate);
  const amount = cents(body.amountCents);

  if (!person || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || amount <= 0) {
    sendJson(res, 400, { error: "Informe de quem e, vencimento e valor do boleto." });
    return;
  }

  db.prepare(`
    INSERT INTO bills (
      workshop_id, person, due_date, amount_cents, checked_by_user_id, checked_by_name,
      date_ok, note, status, created_at, must_not_delay, source,
      invoice_key, invoice_company, purchase_order, danfe_url, invoice_status
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'aberto', ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    user.workshop_id,
    person,
    dueDate,
    amount,
    user.id,
    user.name,
    body.dateOk ? 1 : 0,
    clean(body.note),
    timestamp(),
    body.mustNotDelay ? 1 : 0,
    clean(body.source || "manual"),
    onlyDigits(body.invoiceKey).slice(0, 44),
    clean(body.invoiceCompany),
    clean(body.purchaseOrder),
    cleanUrl(body.danfeUrl),
    onlyDigits(body.invoiceKey).length === 44 ? "chave informada" : ""
  );
  addEvent(user, "boleto", `Boleto de ${person} conferido por ${user.name}${body.mustNotDelay ? " como prioridade maxima" : ""}`);
  sendJson(res, 200, getWorkshopState(user));
}

function updateBill(res, user, billId, body) {
  const bill = db.prepare("SELECT * FROM bills WHERE id = ? AND workshop_id = ? AND deleted_at IS NULL").get(billId, user.workshop_id);
  if (!bill) {
    sendJson(res, 404, { error: "Boleto nao encontrado." });
    return;
  }

  const person = clean(body.person);
  const dueDate = clean(body.dueDate);
  const amount = cents(body.amountCents);
  if (!person || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || amount <= 0) {
    sendJson(res, 400, { error: "Informe de quem e, vencimento e valor do boleto." });
    return;
  }

  const payload = {
    person,
    dueDate,
    amountCents: amount,
    dateOk: Boolean(body.dateOk),
    note: clean(body.note),
    mustNotDelay: Boolean(body.mustNotDelay),
    invoiceKey: onlyDigits(body.invoiceKey).slice(0, 44),
    invoiceCompany: clean(body.invoiceCompany),
    purchaseOrder: clean(body.purchaseOrder),
    danfeUrl: cleanUrl(body.danfeUrl)
  };

  if (needsPanelApproval(user)) {
    createApprovalRequest(res, user, {
      actionType: "update_bill",
      targetId: billId,
      before: billSnapshot(bill),
      payload,
      summary: `Editar boleto de ${bill.person} para ${person} (${moneyText(amount)})`
    });
    return;
  }

  applyBillUpdate(user.workshop_id, billId, payload, null);
  addEvent(user, "boleto", `Boleto de ${person} editado por ${user.name}`);
  sendJson(res, 200, getWorkshopState(user));
}

function toggleBill(res, user, billId) {
  const bill = db.prepare("SELECT * FROM bills WHERE id = ? AND workshop_id = ? AND deleted_at IS NULL").get(billId, user.workshop_id);
  if (!bill) {
    sendJson(res, 404, { error: "Boleto nao encontrado." });
    return;
  }

  const nextStatus = bill.status === "pago" ? "aberto" : "pago";
  db.prepare("UPDATE bills SET status = ?, paid_at = ?, updated_at = ? WHERE id = ?")
    .run(nextStatus, nextStatus === "pago" ? timestamp() : null, timestamp(), billId);
  addEvent(user, "boleto", `Boleto de ${bill.person} marcado como ${nextStatus} por ${user.name}`);
  sendJson(res, 200, getWorkshopState(user));
}

function lookupBillInvoice(res, user, billId) {
  const bill = db.prepare("SELECT * FROM bills WHERE id = ? AND workshop_id = ? AND deleted_at IS NULL").get(billId, user.workshop_id);
  if (!bill) {
    sendJson(res, 404, { error: "Boleto nao encontrado." });
    return;
  }
  const key = onlyDigits(bill.invoice_key);
  if (key.length !== 44) {
    sendJson(res, 400, { error: "Informe a chave da NF-e/DANFE com 44 numeros para buscar os dados." });
    return;
  }
  const info = parseNfeKey(key);
  const company = bill.invoice_company || `CNPJ ${formatCnpj(info.cnpj)}`;
  const purchaseOrder = bill.purchase_order || `NF ${info.number} serie ${Number(info.series)}`;
  db.prepare(`
    UPDATE bills
    SET invoice_company = ?, purchase_order = ?, invoice_status = ?, invoice_last_lookup = ?, updated_at = ?
    WHERE id = ?
  `).run(
    company,
    purchaseOrder,
    `Chave valida: NF ${info.number}, serie ${Number(info.series)}, emitente ${formatCnpj(info.cnpj)}`,
    timestamp(),
    timestamp(),
    billId
  );
  addEvent(user, "nota", `Dados da NF-e do boleto de ${bill.person} consultados por ${user.name}`);
  sendJson(res, 200, getWorkshopState(user));
}

function deleteBill(res, user, billId, body) {
  const bill = db.prepare("SELECT * FROM bills WHERE id = ? AND workshop_id = ? AND deleted_at IS NULL").get(billId, user.workshop_id);
  if (!bill) {
    sendJson(res, 404, { error: "Boleto nao encontrado." });
    return;
  }

  if (needsPanelApproval(user)) {
    createApprovalRequest(res, user, {
      actionType: "delete_bill",
      targetId: billId,
      before: billSnapshot(bill),
      payload: {},
      summary: `Remover boleto de ${bill.person} (${moneyText(bill.amount_cents)})`
    });
    return;
  }

  applyBillDelete(user.workshop_id, billId, user.name, null);
  addEvent(user, "boleto", `Boleto de ${bill.person} removido por ${user.name}`);
  sendJson(res, 200, getWorkshopState(user));
}

function createPanelUser(res, user, body) {
  const workshopId = user.role === "admin" ? Number(body.workshopId || 0) : user.workshop_id;
  if (!workshopId || !db.prepare("SELECT id FROM workshops WHERE id = ?").get(workshopId)) {
    sendJson(res, 400, { error: "Selecione uma oficina valida." });
    return;
  }

  const role = body.role === "owner" && user.role === "admin" ? "owner" : body.role === "mechanic" ? "mechanic" : "employee";
  const name = clean(body.name);
  const username = clean(body.username).toLowerCase();
  const email = clean(body.email).toLowerCase();
  const password = String(body.password || randomPassword());

  if (!name || !email || !/^[a-z0-9._-]{3,32}$/.test(username) || password.length < 7) {
    sendJson(res, 400, { error: "Informe nome, email, usuario valido e senha com pelo menos 7 caracteres." });
    return;
  }
  if (db.prepare("SELECT id FROM users WHERE lower(username) = ?").get(username)) {
    sendJson(res, 400, { error: "Este usuario ja existe." });
    return;
  }

  createUser({ name, username, email, password, role, workshopId, requiresChange: false });
  addEvent(user, "usuario", `${roleLabel(role)} ${name} criado por ${user.name}`);
  sendJson(res, 200, { ...getStateForUser(user), temporaryPassword: password });
}

function updatePanelUser(res, user, userId, body) {
  const target = getManageableUser(user, userId);
  if (!target) {
    sendJson(res, 404, { error: "Usuario nao encontrado para esta oficina." });
    return;
  }

  const name = clean(body.name);
  const email = clean(body.email).toLowerCase();
  const active = body.active === false ? 0 : 1;
  if (!name || !email) {
    sendJson(res, 400, { error: "Informe nome e email." });
    return;
  }
  db.prepare("UPDATE users SET name = ?, email = ?, active = ? WHERE id = ?").run(name, email, active, userId);
  addEvent(user, "usuario", `Usuario ${name} atualizado por ${user.name}`);
  sendJson(res, 200, getStateForUser(user));
}

function resetUserPassword(res, user, userId, body) {
  const target = getManageableUser(user, userId);
  if (!target) {
    sendJson(res, 404, { error: "Usuario nao encontrado para esta oficina." });
    return;
  }

  const password = String(body.password || randomPassword());
  if (password.length < 7) {
    sendJson(res, 400, { error: "A senha precisa ter pelo menos 7 caracteres." });
    return;
  }
  const passwordData = hashPassword(password);
  db.prepare("UPDATE users SET password_hash = ?, password_salt = ?, requires_password_change = 0 WHERE id = ?")
    .run(passwordData.hash, passwordData.salt, userId);
  addEvent(user, "usuario", `Senha de ${target.name} redefinida por ${user.name}`);
  sendJson(res, 200, { ...getStateForUser(user), temporaryPassword: password });
}

function resolvePasswordReset(res, user, requestId) {
  const request = db.prepare(`
    SELECT password_reset_requests.*, users.name, users.role
    FROM password_reset_requests
    JOIN users ON users.id = password_reset_requests.user_id
    WHERE password_reset_requests.id = ? AND password_reset_requests.status = 'pending'
  `).get(requestId);

  if (!request || (user.role !== "admin" && request.workshop_id !== user.workshop_id)) {
    sendJson(res, 404, { error: "Pedido nao encontrado." });
    return;
  }

  const password = randomPassword();
  const passwordData = hashPassword(password);
  db.prepare("UPDATE users SET password_hash = ?, password_salt = ?, requires_password_change = 1 WHERE id = ?")
    .run(passwordData.hash, passwordData.salt, request.user_id);
  db.prepare(`
    UPDATE password_reset_requests
    SET status = 'resolved', resolved_at = ?, resolved_by_user_id = ?, temporary_password = ?
    WHERE id = ?
  `).run(timestamp(), user.id, password, requestId);
  addEvent(user, "senha", `Pedido de senha de ${request.name} resolvido por ${user.name}`);
  sendJson(res, 200, { ...getStateForUser(user), temporaryPassword: password });
}

function getManageableUser(user, userId) {
  if (user.role === "admin") {
    return db.prepare("SELECT * FROM users WHERE id = ? AND role <> 'admin'").get(userId);
  }
  return db.prepare("SELECT * FROM users WHERE id = ? AND workshop_id = ? AND role IN ('employee', 'mechanic')").get(userId, user.workshop_id);
}

function createWorkshopLogin(res, body) {
  const name = clean(body.name);
  const ownerName = clean(body.ownerName || `Dono ${name}`);
  const username = clean(body.username).toLowerCase();
  const email = clean(body.email).toLowerCase();
  const password = String(body.password || randomPassword());

  if (!name || !ownerName || !email || !/^[a-z0-9._-]{3,32}$/.test(username) || password.length < 7) {
    sendJson(res, 400, { error: "Informe oficina, dono, email, usuario valido e senha com pelo menos 7 caracteres." });
    return;
  }
  if (db.prepare("SELECT id FROM users WHERE lower(username) = ?").get(username)) {
    sendJson(res, 400, { error: "Este usuario ja existe." });
    return;
  }

  const workshopId = createWorkshop(name);
  createUser({ name: ownerName, username, email, password, role: "owner", workshopId, requiresChange: false });
  sendJson(res, 200, { ...getAdminState(getAdminUser()), temporaryPassword: password });
}

function renameWorkshop(res, workshopId, body) {
  const name = clean(body.name);
  if (!name) {
    sendJson(res, 400, { error: "Informe o nome da oficina." });
    return;
  }
  db.prepare("UPDATE workshops SET name = ? WHERE id = ?").run(name, workshopId);
  sendJson(res, 200, getAdminState(getAdminUser()));
}

function createApprovalRequest(res, user, request) {
  const existing = db.prepare(`
    SELECT id FROM approval_requests
    WHERE workshop_id = ? AND requested_by_user_id = ? AND action_type = ? AND target_id = ? AND status = 'pending'
  `).get(user.workshop_id, user.id, request.actionType, request.targetId || null);
  if (existing) {
    sendJson(res, 200, {
      ...getWorkshopState(user),
      approvalPending: true,
      approvalMessage: "Ja existe um pedido pendente para o dono aprovar."
    });
    return;
  }

  db.prepare(`
    INSERT INTO approval_requests (
      workshop_id, action_type, target_id, payload_json, before_json, summary, status,
      requested_by_user_id, requested_by_name, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
  `).run(
    user.workshop_id,
    request.actionType,
    request.targetId || null,
    JSON.stringify(request.payload || {}),
    JSON.stringify(request.before || {}),
    clean(request.summary),
    user.id,
    user.name,
    timestamp()
  );
  addEvent(user, "aprovacao", `${user.name} pediu aprovacao: ${request.summary}`);
  sendJson(res, 200, {
    ...getWorkshopState(user),
    approvalPending: true,
    approvalMessage: "Pedido enviado para o dono aprovar no painel dele."
  });
}

function resolveApproval(res, user, requestId, action, body) {
  const request = db.prepare("SELECT * FROM approval_requests WHERE id = ?").get(requestId);
  if (!request || request.status !== "pending" || !canApproveWorkshop(user, request.workshop_id)) {
    sendJson(res, 404, { error: "Pedido de aprovacao nao encontrado." });
    return;
  }

  if (action === "reject") {
    db.prepare(`
      UPDATE approval_requests
      SET status = 'rejected', approved_by_user_id = ?, approved_by_name = ?, rejection_note = ?, resolved_at = ?
      WHERE id = ?
    `).run(user.id, user.name, clean(body.note || "Recusado pelo dono"), timestamp(), requestId);
    addEvent({ ...user, workshop_id: request.workshop_id }, "aprovacao", `${user.name} recusou pedido de ${request.requested_by_name}: ${request.summary}`);
    sendJson(res, 200, getStateForUser(user));
    return;
  }

  const payload = safeJson(request.payload_json);
  try {
    db.exec("BEGIN");
    applyApprovalAction(request, payload, user);
    db.prepare(`
      UPDATE approval_requests
      SET status = 'approved', approved_by_user_id = ?, approved_by_name = ?, resolved_at = ?
      WHERE id = ?
    `).run(user.id, user.name, timestamp(), requestId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    sendJson(res, 400, { error: error.message || "Nao foi possivel aprovar." });
    return;
  }
  addEvent({ ...user, workshop_id: request.workshop_id }, "aprovacao", `${user.name} aprovou pedido de ${request.requested_by_name}: ${request.summary}`);
  sendJson(res, 200, getStateForUser(user));
}

function applyApprovalAction(request, payload, approver) {
  if (request.action_type === "update_movement") {
    applyMovementUpdate(request.workshop_id, request.target_id, payload, approver);
    return;
  }
  if (request.action_type === "update_bill") {
    applyBillUpdate(request.workshop_id, request.target_id, payload, approver);
    return;
  }
  if (request.action_type === "delete_bill") {
    applyBillDelete(request.workshop_id, request.target_id, request.requested_by_name, approver);
    return;
  }
  throw new Error("Tipo de pedido nao reconhecido.");
}

function movementSnapshot(movement) {
  return {
    type: movement.type,
    description: movement.description,
    amountCents: movement.amount_cents,
    operatorName: movement.operator_name,
    createdAt: movement.created_at
  };
}

function billSnapshot(bill) {
  return {
    person: bill.person,
    dueDate: bill.due_date,
    amountCents: bill.amount_cents,
    dateOk: Boolean(bill.date_ok),
    note: bill.note || "",
    mustNotDelay: Boolean(bill.must_not_delay),
    invoiceKey: bill.invoice_key || "",
    invoiceCompany: bill.invoice_company || "",
    purchaseOrder: bill.purchase_order || "",
    danfeUrl: bill.danfe_url || "",
    status: bill.status
  };
}

function applyMovementUpdate(workshopId, movementId, payload, approver) {
  const movement = db.prepare("SELECT id FROM cash_movements WHERE id = ? AND workshop_id = ?").get(movementId, workshopId);
  if (!movement) throw new Error("Movimento nao encontrado.");
  const type = payload.type === "saida" ? "saida" : "entrada";
  const description = clean(payload.description);
  const amount = cents(payload.amountCents);
  if (!description || amount <= 0) throw new Error("Informe descricao e valor do movimento.");
  db.prepare(`
    UPDATE cash_movements
    SET type = ?, description = ?, amount_cents = ?, approved_by_user_id = ?, approved_by_name = ?, updated_at = ?
    WHERE id = ?
  `).run(type, description, amount, approver ? approver.id : null, approver ? approver.name : null, timestamp(), movementId);
}

function applyBillUpdate(workshopId, billId, payload, approver) {
  const bill = db.prepare("SELECT id FROM bills WHERE id = ? AND workshop_id = ? AND deleted_at IS NULL").get(billId, workshopId);
  if (!bill) throw new Error("Boleto nao encontrado.");
  const person = clean(payload.person);
  const dueDate = clean(payload.dueDate);
  const amount = cents(payload.amountCents);
  if (!person || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || amount <= 0) {
    throw new Error("Informe de quem e, vencimento e valor do boleto.");
  }
  db.prepare(`
    UPDATE bills
    SET person = ?, due_date = ?, amount_cents = ?, date_ok = ?, note = ?, must_not_delay = ?,
        invoice_key = ?, invoice_company = ?, purchase_order = ?, danfe_url = ?,
        invoice_status = ?, updated_at = ?
    WHERE id = ?
  `).run(
    person,
    dueDate,
    amount,
    payload.dateOk ? 1 : 0,
    clean(payload.note),
    payload.mustNotDelay ? 1 : 0,
    onlyDigits(payload.invoiceKey).slice(0, 44),
    clean(payload.invoiceCompany),
    clean(payload.purchaseOrder),
    cleanUrl(payload.danfeUrl),
    onlyDigits(payload.invoiceKey).length === 44 ? "chave informada" : clean(payload.invoiceStatus),
    timestamp(),
    billId
  );
}

function applyBillDelete(workshopId, billId, deletedByName, approver) {
  const bill = db.prepare("SELECT id FROM bills WHERE id = ? AND workshop_id = ? AND deleted_at IS NULL").get(billId, workshopId);
  if (!bill) throw new Error("Boleto nao encontrado.");
  db.prepare(`
    UPDATE bills
    SET deleted_at = ?, deleted_by_name = ?, delete_approved_by_name = ?, updated_at = ?
    WHERE id = ?
  `).run(timestamp(), clean(deletedByName), approver ? approver.name : null, timestamp(), billId);
}

function clockTime(res, user, body) {
  if (user.role === "admin") {
    sendJson(res, 403, { error: "Use um login da oficina para bater ponto." });
    return;
  }
  const password = String(body.password || "");
  const current = db.prepare("SELECT * FROM users WHERE id = ?").get(user.id);
  if (!verifyPassword(password, current.password_salt, current.password_hash)) {
    sendJson(res, 400, { error: "Confirme sua senha para registrar o ponto." });
    return;
  }

  const type = body.type === "saida" ? "saida" : "entrada";
  const lastOpen = db.prepare(`
    SELECT * FROM time_entries
    WHERE user_id = ?
    ORDER BY id DESC LIMIT 1
  `).get(user.id);
  if (type === "entrada" && lastOpen && lastOpen.type === "entrada" && localDateKey(lastOpen.created_at) === todayKey()) {
    sendJson(res, 400, { error: "Ja existe entrada registrada hoje para este usuario." });
    return;
  }
  if (type === "saida" && (!lastOpen || lastOpen.type !== "entrada")) {
    sendJson(res, 400, { error: "Registre a entrada antes da saida." });
    return;
  }

  db.prepare(`
    INSERT INTO time_entries (workshop_id, user_id, employee_name, type, verified_by, created_at, note)
    VALUES (?, ?, ?, ?, 'senha do proprio usuario', ?, ?)
  `).run(user.workshop_id, user.id, user.name, type, timestamp(), clean(body.note));
  addEvent(user, "ponto", `${user.name} registrou ponto de ${type}`);
  sendJson(res, 200, getWorkshopState(user));
}

function exportBackup(res, user) {
  const workshopId = user.role === "admin" ? Number(user.workshop_id || 0) : user.workshop_id;
  if (!workshopId && user.role === "admin") {
    sendJson(res, 400, { error: "Entre como dono de uma oficina para baixar backup desta oficina." });
    return;
  }
  const backupUser = user.role === "admin" ? getWorkshopOwner(workshopId) : user;
  const payload = buildBackupPayload(backupUser);
  const filename = `backup-${slugify(payload.workshop.name)}-${todayKey()}.json`;
  res.writeHead(200, {
    "content-type": "application/json; charset=utf-8",
    "content-disposition": `attachment; filename="${filename}"`,
    ...securityHeaders()
  });
  res.end(JSON.stringify(payload, null, 2));
}

function buildBackupPayload(user) {
  const workshopId = user.workshop_id;
  return {
    schemaVersion: 2,
    exportedAt: timestamp(),
    workshop: { id: workshopId, name: user.workshop_name },
    bills: db.prepare("SELECT * FROM bills WHERE workshop_id = ? AND deleted_at IS NULL ORDER BY id").all(workshopId),
    cashSessions: db.prepare("SELECT * FROM cash_sessions WHERE workshop_id = ? ORDER BY id").all(workshopId),
    cashMovements: db.prepare("SELECT * FROM cash_movements WHERE workshop_id = ? ORDER BY id").all(workshopId),
    timeEntries: db.prepare("SELECT * FROM time_entries WHERE workshop_id = ? ORDER BY id").all(workshopId),
    events: db.prepare("SELECT * FROM events WHERE workshop_id = ? ORDER BY id").all(workshopId)
  };
}

function restoreBackup(res, user, body) {
  if (body.confirm !== "RESTAURAR") {
    sendJson(res, 400, { error: "Digite RESTAURAR para confirmar a importacao do backup." });
    return;
  }
  const backup = body.backup || {};
  if (!backup.workshop || !Array.isArray(backup.bills) || !Array.isArray(backup.cashSessions)) {
    sendJson(res, 400, { error: "Arquivo de backup invalido." });
    return;
  }

  const workshopId = user.workshop_id;
  const sessionMap = new Map();
  try {
    db.exec("BEGIN");
    db.prepare("DELETE FROM approval_requests WHERE workshop_id = ?").run(workshopId);
    db.prepare("DELETE FROM cash_movements WHERE workshop_id = ?").run(workshopId);
    db.prepare("DELETE FROM cash_sessions WHERE workshop_id = ?").run(workshopId);
    db.prepare("DELETE FROM bills WHERE workshop_id = ?").run(workshopId);
    db.prepare("DELETE FROM time_entries WHERE workshop_id = ?").run(workshopId);
    db.prepare("DELETE FROM events WHERE workshop_id = ?").run(workshopId);

    (backup.cashSessions || []).forEach((item) => {
      const result = db.prepare(`
        INSERT INTO cash_sessions (
          workshop_id, opened_by_user_id, opened_by_name, opened_at, opening_amount_cents, note,
          open_approved_by_user_id, open_approved_by_name, closed_by_user_id, closed_by_name, closed_at,
          close_approved_by_user_id, close_approved_by_name, expected_amount_cents, counted_amount_cents,
          difference_cents, count_details, status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        workshopId, user.id, clean(item.opened_by_name || user.name), clean(item.opened_at || timestamp()),
        cents(item.opening_amount_cents), clean(item.note), null, null,
        item.closed_by_name ? user.id : null, clean(item.closed_by_name), item.closed_at || null,
        null, null, cents(item.expected_amount_cents), cents(item.counted_amount_cents),
        cents(item.difference_cents), clean(item.count_details), item.status === "open" ? "open" : "closed"
      );
      sessionMap.set(Number(item.id), Number(result.lastInsertRowid));
    });

    (backup.cashMovements || []).forEach((item) => {
      const cashSessionId = sessionMap.get(Number(item.cash_session_id));
      if (!cashSessionId) return;
      db.prepare(`
        INSERT INTO cash_movements (workshop_id, cash_session_id, type, description, amount_cents, operator_user_id, operator_name, approved_by_user_id, approved_by_name, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(workshopId, cashSessionId, item.type === "saida" ? "saida" : "entrada", clean(item.description), cents(item.amount_cents), user.id, clean(item.operator_name || user.name), null, clean(item.approved_by_name), clean(item.created_at || timestamp()), item.updated_at || null);
    });

    (backup.bills || []).forEach((item) => {
      db.prepare(`
        INSERT INTO bills (
          workshop_id, person, due_date, amount_cents, checked_by_user_id, checked_by_name,
          date_ok, note, status, created_at, updated_at, paid_at, must_not_delay, source,
          invoice_key, invoice_company, purchase_order, danfe_url, invoice_status, invoice_last_lookup
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        workshopId,
        clean(item.person),
        clean(item.due_date),
        cents(item.amount_cents),
        user.id,
        clean(item.checked_by_name || user.name),
        item.date_ok ? 1 : 0,
        clean(item.note),
        item.status === "pago" ? "pago" : "aberto",
        clean(item.created_at || timestamp()),
        item.updated_at || null,
        item.paid_at || null,
        item.must_not_delay ? 1 : 0,
        clean(item.source || "backup"),
        onlyDigits(item.invoice_key).slice(0, 44),
        clean(item.invoice_company),
        clean(item.purchase_order),
        cleanUrl(item.danfe_url),
        clean(item.invoice_status),
        item.invoice_last_lookup || null
      );
    });

    (backup.timeEntries || []).forEach((item) => {
      db.prepare(`
        INSERT INTO time_entries (workshop_id, user_id, employee_name, type, verified_by, created_at, note)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(workshopId, user.id, clean(item.employee_name || user.name), item.type === "saida" ? "saida" : "entrada", clean(item.verified_by || "backup"), clean(item.created_at || timestamp()), clean(item.note));
    });

    addEvent(user, "backup", `Backup restaurado por ${user.name}`);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    sendJson(res, 400, { error: "Nao foi possivel restaurar o backup." });
    return;
  }
  sendJson(res, 200, getWorkshopState(user));
}

function exportPdfReport(res, user, dateValue) {
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(String(dateValue || "")) ? String(dateValue) : todayKey();
  const state = getWorkshopState(user);
  const lines = buildDailyReportLines(state, dateKey);
  const pdf = createSimplePdf(`Relatorio ${state.workshop.name}`, lines);
  res.writeHead(200, {
    "content-type": "application/pdf",
    "content-disposition": `attachment; filename="relatorio-${slugify(state.workshop.name)}-${dateKey}.pdf"`,
    ...securityHeaders()
  });
  res.end(pdf);
}

function buildDailyReportLines(state, dateKey) {
  const lines = [
    `Relatorio diario - ${state.workshop.name}`,
    `Data: ${formatDateBr(dateKey)}`,
    `Gerado em: ${formatDateTimeBr(timestamp())}`,
    ""
  ];
  const movements = (state.movements || []).filter((item) => localDateKey(item.created_at) === dateKey);
  const sessions = (state.sessions || []).filter((item) => localDateKey(item.closed_at) === dateKey);
  const timeEntries = (state.timeEntries || []).filter((item) => localDateKey(item.created_at) === dateKey);
  const billsToday = (state.bills || []).filter((item) => item.due_date === dateKey);
  const urgentBills = (state.bills || []).filter((item) => item.status === "aberto" && item.due_date <= dateKey);

  lines.push("Caixa");
  if (state.currentCash && localDateKey(state.currentCash.opened_at) === dateKey) {
    lines.push(`- Aberto por ${state.currentCash.opened_by_name} as ${formatDateTimeBr(state.currentCash.opened_at)} com ${moneyText(state.currentCash.opening_amount_cents)}`);
  }
  sessions.forEach((item) => {
    lines.push(`- Fechado por ${item.closed_by_name}: esperado ${moneyText(item.expected_amount_cents)}, contado ${moneyText(item.counted_amount_cents)}, diferenca ${moneyText(item.difference_cents)}`);
  });
  if (!sessions.length && !(state.currentCash && localDateKey(state.currentCash.opened_at) === dateKey)) lines.push("- Nenhum caixa registrado no dia.");

  lines.push("", "Movimentacoes dos funcionarios");
  if (!movements.length) lines.push("- Nenhuma movimentacao no dia.");
  movements.forEach((item) => {
    lines.push(`- ${formatDateTimeBr(item.created_at)} | ${item.operator_name} | ${item.type} | ${item.description} | ${moneyText(item.amount_cents)}`);
  });

  lines.push("", "Boletos do dia");
  if (!billsToday.length) lines.push("- Nenhum boleto vencendo no dia.");
  billsToday.forEach((item) => {
    lines.push(`- ${item.person} | ${moneyText(item.amount_cents)} | ${item.status} | ${billInvoiceText(item)} | conferido por ${item.checked_by_name}${item.must_not_delay ? " | NAO ATRASAR" : ""}`);
  });

  lines.push("", "Boletos urgentes");
  if (!urgentBills.length) lines.push("- Nenhum boleto urgente.");
  urgentBills.forEach((item) => {
    lines.push(`- ${item.person} | vence ${formatDateBr(item.due_date)} | ${moneyText(item.amount_cents)} | ${billInvoiceText(item)}${item.must_not_delay ? " | NAO ATRASAR" : ""}`);
  });

  lines.push("", "Ponto dos funcionarios e mecanicos");
  if (!timeEntries.length) lines.push("- Nenhum ponto registrado no dia.");
  timeEntries.forEach((item) => {
    lines.push(`- ${item.employee_name} | ${item.type} | ${formatDateTimeBr(item.created_at)} | verificado por ${item.verified_by}`);
  });

  return lines;
}

function canManageUsers(user) {
  return user.role === "owner" || user.role === "admin";
}

function needsPanelApproval(user) {
  return user.role === "employee";
}

function canApproveWorkshop(user, workshopId) {
  return user.role === "admin" || (user.role === "owner" && Number(user.workshop_id) === Number(workshopId));
}

function requireCashAccess(res, user, callback) {
  if (!user.workshop_id) {
    sendJson(res, 403, { error: "Entre com o login de uma oficina para usar esta area." });
    return;
  }
  if (!["owner", "employee"].includes(user.role)) {
    sendJson(res, 403, { error: "Este acesso e somente para bater ponto." });
    return;
  }
  callback();
}

function requireWorkshop(res, user, callback) {
  if (!user.workshop_id) {
    sendJson(res, 403, { error: "Entre com o login de uma oficina para usar esta area." });
    return;
  }
  callback();
}

function requireOwnerOrAdmin(res, user, callback) {
  if (!canManageUsers(user)) {
    sendJson(res, 403, { error: "Apenas dono da oficina ou admin pode acessar esta area." });
    return;
  }
  callback();
}

function requireAdmin(res, user, callback) {
  if (user.role !== "admin") {
    sendJson(res, 403, { error: "Apenas o admin pode acessar esta area." });
    return;
  }
  callback();
}

function addEvent(user, type, text) {
  db.prepare("INSERT INTO events (workshop_id, user_id, type, text, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(user.workshop_id || null, user.id, type, text, timestamp());
}

function getCurrentUser(req) {
  const token = parseCookies(req).co_session;
  if (!token) return null;
  return db.prepare(`
    SELECT users.*, workshops.name AS workshop_name
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    LEFT JOIN workshops ON workshops.id = users.workshop_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND users.active = 1
  `).get(hashToken(token), new Date().toISOString()) || null;
}

function getAdminUser() {
  return db.prepare(`
    SELECT users.*, NULL AS workshop_name
    FROM users
    WHERE role = 'admin'
    ORDER BY id LIMIT 1
  `).get();
}

function getWorkshopOwner(workshopId) {
  return db.prepare(`
    SELECT users.*, workshops.name AS workshop_name
    FROM users
    JOIN workshops ON workshops.id = users.workshop_id
    WHERE users.workshop_id = ? AND users.role = 'owner' AND users.active = 1
    ORDER BY users.id LIMIT 1
  `).get(workshopId);
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    role: user.role,
    roleLabel: roleLabel(user.role),
    requiresPasswordChange: Boolean(user.requires_password_change),
    workshopId: user.workshop_id,
    workshopName: user.workshop_name
  };
}

function roleLabel(role) {
  return { admin: "Admin", owner: "Dono", employee: "Funcionario", mechanic: "Mecanico" }[role] || role;
}

function readJson(req, callback) {
  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
    if (raw.length > requestLimitBytes) req.destroy();
  });
  req.on("end", () => {
    try {
      callback(raw ? JSON.parse(raw) : {});
    } catch (error) {
      callback({});
    }
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...securityHeaders()
  });
  res.end(JSON.stringify(data));
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(publicDir, safePath));
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Acesso negado");
    return;
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404);
      res.end("Nao encontrado");
      return;
    }
    res.writeHead(200, {
      "content-type": contentType(filePath),
      "cache-control": filePath.endsWith("index.html") ? "no-store" : "public, max-age=3600",
      ...securityHeaders()
    });
    res.end(content);
  });
}

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8"
  }[ext] || "application/octet-stream";
}

function securityHeaders() {
  return {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
  };
}

function isSameOriginRequest(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originUrl = new URL(origin);
    return originUrl.host === req.headers.host;
  } catch (error) {
    return false;
  }
}

function getClientKey(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "local").split(",")[0].trim();
}

function registerBadLogin(key) {
  const now = Date.now();
  const attempt = loginAttempts.get(key) || { count: 0, firstAt: now, blockUntil: 0 };
  if (now - attempt.firstAt > 10 * 60 * 1000) {
    attempt.count = 0;
    attempt.firstAt = now;
  }
  attempt.count += 1;
  attempt.blockUntil = attempt.count >= 8 ? now + 10 * 60 * 1000 : 0;
  loginAttempts.set(key, attempt);
}

function parseCookies(req) {
  return String(req.headers.cookie || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((cookies, part) => {
      const index = part.indexOf("=");
      if (index === -1) return cookies;
      cookies[part.slice(0, index)] = decodeURIComponent(part.slice(index + 1));
      return cookies;
    }, {});
}

function setCookie(res, token) {
  const pieces = [
    `co_session=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    `Max-Age=${sessionDays * 24 * 60 * 60}`
  ];
  if (cookieSecure) pieces.push("Secure");
  res.setHeader("Set-Cookie", pieces.join("; "));
}

function clearCookie(res) {
  res.setHeader("Set-Cookie", "co_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(String(password), salt, 210000, 32, "sha256").toString("hex");
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const actual = hashPassword(password, salt).hash;
  const actualBuffer = Buffer.from(actual, "hex");
  const expectedBuffer = Buffer.from(expectedHash, "hex");
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function randomPassword() {
  return `${crypto.randomBytes(6).toString("base64url")}A1`;
}

function createSimplePdf(title, lines) {
  const cleanLines = [title, "", ...lines].map(pdfText);
  const pages = [];
  for (let index = 0; index < cleanLines.length; index += 42) {
    pages.push(cleanLines.slice(index, index + 42));
  }
  const objects = [];
  const pageObjectIds = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(null);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  pages.forEach((pageLines) => {
    const contentId = objects.length + 2;
    const pageId = objects.length + 1;
    pageObjectIds.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    const stream = buildPdfStream(pageLines);
    objects.push(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
  });

  objects[1] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjectIds.length} >>`;
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

function buildPdfStream(lines) {
  const commands = ["BT", "/F1 10 Tf", "45 800 Td", "14 TL"];
  lines.forEach((line, index) => {
    if (index > 0) commands.push("T*");
    commands.push(`(${escapePdf(line)}) Tj`);
  });
  commands.push("ET");
  return commands.join("\n");
}

function pdfText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .slice(0, 110);
}

function escapePdf(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function formatDateBr(value) {
  if (!value) return "";
  const [year, month, day] = String(value).slice(0, 10).split("-");
  return day && month && year ? `${day}/${month}/${year}` : String(value);
}

function formatDateTimeBr(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: localTimeZone,
    dateStyle: "short",
    timeStyle: "short"
  }).format(new Date(value));
}

function todayKey() {
  return localDateKey(timestamp());
}

function localDateKey(value) {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: localTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(value));
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function moneyText(value) {
  const amount = Number(value || 0) / 100;
  return amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function billInvoiceText(item) {
  const pieces = [];
  if (item.purchase_order) pieces.push(`Pedido/nota: ${item.purchase_order}`);
  if (item.invoice_company) pieces.push(`Empresa: ${item.invoice_company}`);
  if (item.invoice_key) pieces.push(`Chave: ${String(item.invoice_key).slice(-8)}`);
  return pieces.length ? pieces.join(" | ") : "Sem nota vinculada";
}

function parseNfeKey(key) {
  const digits = onlyDigits(key);
  if (digits.length !== 44) throw new Error("Chave da NF-e invalida.");
  return {
    uf: digits.slice(0, 2),
    yearMonth: digits.slice(2, 6),
    cnpj: digits.slice(6, 20),
    model: digits.slice(20, 22),
    series: digits.slice(22, 25),
    number: digits.slice(25, 34),
    emissionType: digits.slice(34, 35),
    code: digits.slice(35, 43),
    verifier: digits.slice(43, 44)
  };
}

function formatCnpj(value) {
  const digits = onlyDigits(value).padStart(14, "0").slice(0, 14);
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

function cleanUrl(value) {
  const text = clean(value);
  if (!text) return "";
  try {
    const url = new URL(text);
    return ["http:", "https:"].includes(url.protocol) ? url.toString().slice(0, 300) : "";
  } catch (error) {
    return "";
  }
}

function onlyDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function safeJson(value) {
  try {
    return JSON.parse(value || "{}");
  } catch (error) {
    return {};
  }
}

function timestamp() {
  return new Date().toISOString();
}

function clean(value) {
  return String(value || "").trim().slice(0, 300);
}

function cents(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.round(number);
}

function slugify(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
