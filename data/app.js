const MODES = {
  auto_timer: "Auto con timer",
  auto_water: "Auto Water",
  manual:     "Manual Timer"
};

const FIELDS = [
  ["timerDetect", "Timer Detect (s)",   "auto_timer auto_water"],
  ["timerOn",     "Timer ON (min)",     "auto_timer"],
  ["timerEmpty",  "Timer Empty (s)",    "auto_water"],
  ["manualTimer", "Manual Timer (min)", "manual"]
];

let config = null;
let lastStatus = null;
let saveTimer = null;

function jsonPost(body) {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  };
}

async function api(path, options) {
  const r = await fetch(path, options);
  if (!r.ok) throw new Error(path + " " + r.status);
  return r.json();
}

function el(html) {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

/* ---------- Rendering ---------- */

function linkedHtml(p) {
  if (p.sensors.length === 0) return '<div class="none">Nessun sensore associato</div>';
  return p.sensors.map(function (sid) {
    const s = config.sensors.find(function (x) { return x.id === sid; });
    const name = s ? (s.name || "Sensore " + sid) : "Sensore " + sid;
    return `
      <div class="chip" data-sensor-id="${sid}">
        <span>${sid} - ${esc(name)}</span>
        <span class="badge dry" data-role="wet">--</span>
      </div>`;
  }).join("");
}

function renderLinked(p) {
  const box = document.querySelector("#pump-" + p.id + ' [data-role="linked"]');
  box.innerHTML = linkedHtml(p);
}

function renderPumps() {
  const box = document.getElementById("pumps");
  box.innerHTML = "";

  config.pumps.forEach(function (p) {
    const sensorOpts = config.sensors.map(function (s) {
      return `
      <label class="sensor-opt">
        <input type="checkbox" data-pump="${p.id}" data-sensor="${s.id}"
               ${p.sensors.includes(s.id) ? "checked" : ""}>
        ${s.id} - ${esc(s.name || "Sensore " + s.id)}
      </label>`;
    }).join("");

    const fields = FIELDS.map(function (f) {
      return `
      <label class="field" data-show="${f[2]}">
        ${f[1]}
        <input type="number" min="0" step="1" data-pump="${p.id}" data-field="${f[0]}"
               value="${p[f[0]]}">
      </label>`;
    }).join("");

    const modeOpts = Object.keys(MODES).map(function (k) {
      return `<option value="${k}" ${p.mode === k ? "selected" : ""}>${MODES[k]}</option>`;
    }).join("");

    const card = el(`
      <div class="card" id="pump-${p.id}" data-mode="${p.mode}">
        <div class="card-head">
          <span class="id">${p.id}</span>
          <input type="text" placeholder="Nome pompa" maxlength="24"
                 data-pump="${p.id}" data-field="name" value="${esc(p.name)}">
          <span class="badge off" data-role="state">--</span>
        </div>

        <label class="field">
          Modalità
          <select data-pump="${p.id}" data-field="mode">${modeOpts}</select>
        </label>

        ${fields}

        <div class="linked">
          <div class="linked-title">Sensori associati</div>
          <div data-role="linked">${linkedHtml(p)}</div>
        </div>

        <details>
          <summary>Scegli sensori (<span data-role="count">${p.sensors.length}</span>)</summary>
          ${sensorOpts}
        </details>

        <div class="actions">
          <button class="manual" data-act="manual" data-pump="${p.id}">Avvia manuale</button>
          <button class="warn" data-act="stop" data-pump="${p.id}">Stop</button>
        </div>
        <div class="hint" data-role="remaining"></div>
      </div>`);

    box.appendChild(card);
    applyMode(card, p.mode);
  });

  if (lastStatus) applyStatus(lastStatus);
}

function applyMode(card, mode) {
  card.dataset.mode = mode;
  card.querySelectorAll("[data-show]").forEach(function (f) {
    f.hidden = !f.dataset.show.split(" ").includes(mode);
  });
  card.querySelector('[data-act="manual"]').hidden = (mode !== "manual");
}

function renderSensors() {
  const box = document.getElementById("sensors");
  box.innerHTML = "";
  config.sensors.forEach(function (s) {
    box.appendChild(el(`
      <div class="card" id="sensor-${s.id}" data-sensor-id="${s.id}">
        <div class="card-head">
          <span class="id">${s.id}</span>
          <input type="text" placeholder="Nome sensore" maxlength="24"
                 data-sensor-name="${s.id}" value="${esc(s.name)}">
          <span class="badge dry" data-role="wet">--</span>
        </div>
      </div>`));
  });
}

function renderUdp() {
  document.getElementById("udp-enabled").checked = config.udp.enabled;
  document.getElementById("udp-interval").value = config.udp.intervalSec;
  document.getElementById("heel-enabled").checked = config.heel.enabled;
  document.getElementById("heel-port").value = config.heel.port;
  document.getElementById("all-on-timer").value = config.allOnTimer || 5;

  const list = document.getElementById("udp-list");
  list.innerHTML = "";
  config.udp.targets.forEach(function (t, i) {
    list.appendChild(el(`
      <div class="udp-item">
        <input class="ip" type="text" placeholder="192.168.1.50" data-udp="${i}" data-k="ip" value="${esc(t.ip)}">
        <input class="port" type="number" min="1" max="65535" data-udp="${i}" data-k="port" value="${t.port}">
        <button class="warn" data-udp-del="${i}">Elimina</button>
      </div>`));
  });
}

/* ---------- Stato live ---------- */

function applyStatus(s) {
  s.pumps.forEach(function (p) {
    const card = document.getElementById("pump-" + p.id);
    if (!card) return;
    const badge = card.querySelector('[data-role="state"]');
    badge.textContent = p.running ? "ACCESA" : "SPENTA";
    badge.className = "badge " + (p.running ? "on" : "off");
    card.querySelector('[data-role="remaining"]').textContent =
      (p.running && p.remainingSec != null) ? "Tempo residuo: " + p.remainingSec + " s" : "";
  });

  s.sensors.forEach(function (x) {
    document.querySelectorAll('[data-sensor-id="' + x.id + '"] [data-role="wet"]').forEach(function (badge) {
      badge.textContent = x.wet ? "ACQUA" : "ASCIUTTO";
      badge.className = "badge " + (x.wet ? "wet" : "dry");
    });
  });

  document.getElementById("heel").textContent =
    (s.heel == null) ? "--" : Number(s.heel).toFixed(1);
}

/* ---------- Salvataggio ---------- */

const IP_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

async function saveConfig() {
  clearTimeout(saveTimer);
  const msg = document.getElementById("save-msg");

  const bad = config.udp.targets.find(function (t) {
    return !IP_RE.test(t.ip) || t.port < 1 || t.port > 65535;
  });
  if (bad) { msg.textContent = "Non salvato: IP o porta non valida"; return; }

  try {
    await api("/api/config", jsonPost(config));
    msg.textContent = "Salvato";
  } catch (err) {
    msg.textContent = "Errore salvataggio";
  }
  setTimeout(function () { msg.textContent = ""; }, 3000);
}

function scheduleSave() {
  document.getElementById("save-msg").textContent = "Modifiche non salvate...";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveConfig, 1500);
}

/* ---------- Eventi ---------- */

document.addEventListener("input", function (e) {
  const t = e.target;

  if (t.dataset.pump && t.dataset.field) {
    const p = config.pumps.find(function (x) { return x.id == t.dataset.pump; });
    const f = t.dataset.field;
    p[f] = (t.type === "number") ? Number(t.value) : t.value;
    if (f === "mode") applyMode(document.getElementById("pump-" + p.id), p.mode);
    scheduleSave();
  }

  if (t.dataset.sensorName) {
    const s = config.sensors.find(function (x) { return x.id == t.dataset.sensorName; });
    s.name = t.value;
    scheduleSave();
  }

  if (t.dataset.udp !== undefined) {
    const item = config.udp.targets[t.dataset.udp];
    item[t.dataset.k] = (t.dataset.k === "port") ? Number(t.value) : t.value.trim();
    scheduleSave();
  }

  if (t.id === "udp-enabled")  { config.udp.enabled = t.checked; scheduleSave(); }
  if (t.id === "udp-interval") { config.udp.intervalSec = Number(t.value); scheduleSave(); }
  if (t.id === "heel-enabled") { config.heel.enabled = t.checked; scheduleSave(); }
  if (t.id === "heel-port")    { config.heel.port = Number(t.value); scheduleSave(); }
  if (t.id === "all-on-timer") { config.allOnTimer = Number(t.value); scheduleSave(); }
});

document.addEventListener("change", function (e) {
  const t = e.target;

  if (t.dataset.pump && t.dataset.sensor) {
    const p = config.pumps.find(function (x) { return x.id == t.dataset.pump; });
    const sid = Number(t.dataset.sensor);
    p.sensors = p.sensors.filter(function (x) { return x !== sid; });
    if (t.checked) p.sensors.push(sid);
    p.sensors.sort(function (a, b) { return a - b; });
    document.querySelector("#pump-" + p.id + ' [data-role="count"]').textContent = p.sensors.length;
    renderLinked(p);
    if (lastStatus) applyStatus(lastStatus);
    scheduleSave();
  }

  if (t.dataset.sensorName) renderPumps();
});

document.addEventListener("click", async function (e) {
  const b = e.target;

  if (b.dataset.act) {
    try {
      await api("/api/pump/" + b.dataset.act, jsonPost({ id: Number(b.dataset.pump) }));
      refreshStatus();
    } catch (err) {
      alert("Comando non riuscito");
    }
  }

  if (b.dataset.udpDel !== undefined) {
    config.udp.targets.splice(Number(b.dataset.udpDel), 1);
    renderUdp();
    scheduleSave();
  }
});

document.getElementById("udp-add").onclick = function () {
  config.udp.targets.push({ ip: "", port: 10110 });
  renderUdp();
  scheduleSave();
};

document.getElementById("btn-save").onclick = saveConfig;

document.getElementById("btn-all-on").onclick = async function () {
  const minutes = Number(document.getElementById("all-on-timer").value);
  if (!(minutes >= 1)) { alert("Inserisci un Timer ALL ON valido (minuti)"); return; }
  if (!confirm("Avviare TUTTE le pompe per " + minutes + " min?")) return;
  try {
    await api("/api/pumps/all_on", jsonPost({ minutes: minutes }));
    refreshStatus();
  } catch (err) {
    alert("Comando ALL ON non riuscito");
  }
};

document.getElementById("btn-all-off").onclick = async function () {
  try {
    await api("/api/pumps/all_off", jsonPost({}));
    refreshStatus();
  } catch (err) {
    alert("Comando ALL OFF non riuscito");
  }
};

/* ---------- Avvio ---------- */

async function loadConfig() {
  config = await api("/api/config");
  renderPumps();
  renderSensors();
  renderUdp();
}

async function refreshStatus() {
  const conn = document.getElementById("conn");
  try {
    const s = await api("/api/status");
    lastStatus = s;
    applyStatus(s);
    conn.textContent = "Online";
    conn.className = "badge on";
  } catch (err) {
    conn.textContent = "Offline";
    conn.className = "badge off";
  }
}

(async function init() {
  try {
    await loadConfig();
  } catch (e) {
    alert("Impossibile leggere la configurazione");
  }
  refreshStatus();
  setInterval(refreshStatus, 1000);
})();
