(function () {
  'use strict';

  // Zero-build admin dashboard. The deployed Bharat Worker URL is baked in
  // as the default (it is a public URL, also embedded in the vocl-demo web
  // bundle via VITE_API_BASE_URL) so nobody has to type it at login. It can
  // still be overridden on the login screen (saved to localStorage) or via
  // ?worker=<url>. The admin password itself is never stored here — it is a
  // Worker secret (ADMIN_PASSWORD) verified server-side.
  var DEFAULT_WORKER_URL = 'https://vocl-for-bharat.aiprojecttester.workers.dev';
  var WORKER_URL_KEY = 'vocl_admin_worker_url';
  var TOKEN_KEY = 'vocl_admin_token';
  var REFRESH_MS = 15000;

  var state = {
    token: sessionStorage.getItem(TOKEN_KEY) || '',
    workerUrl: (localStorage.getItem(WORKER_URL_KEY) || DEFAULT_WORKER_URL).replace(/\/+$/, ''),
    tab: 'overview',
    overview: null,
    liveEvents: [],
    selectedDevice: null,
    selectedUser: null,
    timer: null,
  };

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return isNaN(d.getTime()) ? esc(iso) : d.toLocaleString();
  }
  function apiUrl(path) { return state.workerUrl + path; }
  function authHeaders() {
    return { Authorization: 'Bearer ' + state.token, 'Content-Type': 'application/json' };
  }

  function showLogin(error) {
    stopAutoRefresh();
    $('login-view').hidden = false;
    $('dashboard-view').hidden = true;
    $('worker-url').value = state.workerUrl;
    if (error) {
      var el = $('login-error');
      el.textContent = error;
      el.hidden = false;
    }
  }

  function showDashboard() {
    $('login-view').hidden = true;
    $('dashboard-view').hidden = false;
    loadActiveTab();
    restartAutoRefresh();
  }

  async function apiGet(path) {
    var res = await fetch(apiUrl(path), { headers: authHeaders() });
    if (res.status === 401) {
      state.token = '';
      sessionStorage.removeItem(TOKEN_KEY);
      showLogin('Session expired. Please sign in again.');
      throw new Error('Unauthorized');
    }
    if (!res.ok) throw new Error('Request failed (' + res.status + ')');
    return res.json();
  }

  // ---- Login / logout -------------------------------------------------------
  $('login-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var workerUrl = $('worker-url').value.trim().replace(/\/+$/, '');
    var password = $('admin-password').value;
    var errEl = $('login-error');
    errEl.hidden = true;
    if (!workerUrl) {
      errEl.textContent = 'Enter the Worker URL.';
      errEl.hidden = false;
      return;
    }
    state.workerUrl = workerUrl;
    localStorage.setItem(WORKER_URL_KEY, workerUrl);
    try {
      var res = await fetch(apiUrl('/api/admin/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: password }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.token) {
        errEl.textContent = data.error || 'Sign-in failed (' + res.status + ')';
        errEl.hidden = false;
        return;
      }
      state.token = data.token;
      sessionStorage.setItem(TOKEN_KEY, data.token);
      $('admin-password').value = '';
      showDashboard();
    } catch (err) {
      errEl.textContent = 'Cannot reach Worker at ' + workerUrl;
      errEl.hidden = false;
    }
  });

  $('logout-btn').addEventListener('click', function () {
    state.token = '';
    sessionStorage.removeItem(TOKEN_KEY);
    closePanel();
    showLogin('');
  });

  if (sessionStorage.getItem(WORKER_URL_KEY) || localStorage.getItem(WORKER_URL_KEY)) {
    state.workerUrl = localStorage.getItem(WORKER_URL_KEY) || state.workerUrl;
  }
  if (!state.workerUrl) {
    var params = new URLSearchParams(window.location.search);
    var fromQuery = params.get('worker');
    if (fromQuery) {
      state.workerUrl = fromQuery.replace(/\/+$/, '');
      localStorage.setItem(WORKER_URL_KEY, state.workerUrl);
    }
  }

  // ---- Tabs / refresh -------------------------------------------------------
  document.querySelectorAll('.tab').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.tab = btn.getAttribute('data-tab');
      document.querySelectorAll('.tab').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      ['overview', 'users', 'live'].forEach(function (t) {
        $('tab-' + t).hidden = t !== state.tab;
      });
      loadActiveTab();
    });
  });

  $('refresh-btn').addEventListener('click', loadActiveTab);
  $('auto-refresh').addEventListener('change', restartAutoRefresh);

  function restartAutoRefresh() {
    stopAutoRefresh();
    if (!$('dashboard-view').hidden && $('auto-refresh').checked) {
      state.timer = setInterval(loadActiveTab, REFRESH_MS);
    }
  }
  function stopAutoRefresh() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }

  async function loadActiveTab() {
    if (!state.token) return;
    try {
      if (state.tab === 'overview') await loadOverview();
      else if (state.tab === 'users') await loadUsers();
      else if (state.tab === 'live') await loadLive();
    } catch (err) {
      /* apiGet already routes 401 to login; keep last rendered data otherwise */
    }
  }

  // ---- Overview -------------------------------------------------------------
  function barsHtml(map) {
    var entries = Object.entries(map || {}).sort(function (a, b) { return b[1] - a[1]; });
    if (entries.length === 0) return '<p class="muted">No data yet.</p>';
    var max = entries[0][1] || 1;
    return entries.slice(0, 12).map(function (entry) {
      var pct = Math.max(2, Math.round((entry[1] / max) * 100));
      return '<div class="bar-row"><span class="bar-name" title="' + esc(entry[0]) + '">' +
        esc(entry[0]) + '</span><span class="bar-track"><span class="bar-fill" style="width:' +
        pct + '%"></span></span><span class="bar-count">' + entry[1] + '</span></div>';
    }).join('');
  }

  function kpiCard(value, label) {
    return '<div class="kpi-card"><div class="kpi-value">' + esc(value) +
      '</div><div class="kpi-label">' + esc(label) + '</div></div>';
  }

  async function loadOverview() {
    var data = await apiGet('/api/admin/overview?days=30');
    state.overview = data;
    $('kpis').innerHTML =
      kpiCard(data.totalUsers, 'Users') +
      kpiCard(data.totalLogins, 'Logins') +
      kpiCard(data.activeUsers24h, 'Active 24h') +
      kpiCard(data.activeUsers7d, 'Active 7d') +
      kpiCard(data.drillsStarted, 'Drills Started') +
      kpiCard(data.drillsCompleted, 'Drills Completed') +
      kpiCard(data.anonymousVisitors, 'Anonymous Devices') +
      kpiCard(data.totalEvents, 'Total Events');
    $('by-device-type').innerHTML = barsHtml(data.byDeviceType);
    $('by-os').innerHTML = barsHtml(data.byOs);
    $('by-browser').innerHTML = barsHtml(data.byBrowser);
    $('by-country').innerHTML = barsHtml(data.byCountry);
    $('by-event-name').innerHTML = barsHtml(data.byEventName);
    // Users tab shares the same payload.
    renderUsers((data.users || []).filter(matchesSearch));
  }

  // ---- Users ----------------------------------------------------------------
  function matchesSearch(u) {
    var q = $('user-search').value.trim().toLowerCase();
    return !q || u.email.toLowerCase().includes(q);
  }

  async function loadUsers() {
    if (!state.overview) await loadOverview();
    else renderUsers((state.overview.users || []).filter(matchesSearch));
  }

  function renderUsers(users) {
    $('users-count').textContent = users.length + ' user(s)';
    $('users-tbody').innerHTML = users.map(function (u) {
      return '<tr data-email="' + esc(u.email) + '">' +
        '<td>' + esc(u.email) + '</td>' +
        '<td>' + u.login_count + '</td>' +
        '<td>' + u.device_count + '</td>' +
        '<td>' + u.event_count + '</td>' +
        '<td>' + esc(u.last_location || '—') + '</td>' +
        '<td>' + fmtDate(u.last_seen) + '</td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">No users yet.</td></tr>';
    $('users-tbody').querySelectorAll('tr[data-email]').forEach(function (row) {
      row.addEventListener('click', function () { openUser(row.getAttribute('data-email')); });
    });
  }

  $('user-search').addEventListener('input', function () {
    if (state.overview) renderUsers((state.overview.users || []).filter(matchesSearch));
  });

  function deviceLabel(d) {
    var info = d.device_info || {};
    return [info.device_type, info.os, info.browser].filter(Boolean).join(' · ') || d.device_id.slice(0, 8);
  }

  function eventItemHtml(e) {
    var payload = {
      metadata: e.metadata || {},
      device_info: e.device_info || {},
      geo_info: e.geo_info || {},
      page_path: e.page_path,
      device_id: e.device_id,
      tab_session_id: e.tab_session_id,
    };
    return '<div class="event-item"><div class="event-head"><span class="event-name">' +
      esc(e.event_name) + '</span><span class="event-time">' + fmtDate(e.created_at) +
      '</span></div><div class="event-json">' + esc(JSON.stringify(payload, null, 2)) + '</div></div>';
  }

  function bindExpandable(container) {
    container.querySelectorAll('.event-item .event-head').forEach(function (head) {
      head.addEventListener('click', function () {
        head.parentElement.classList.toggle('open');
      });
    });
  }

  async function openUser(email) {
    var data = await apiGet('/api/admin/user?email=' + encodeURIComponent(email) + '&limit=500');
    state.selectedUser = data;
    state.selectedDevice = data.devices && data.devices[0] ? data.devices[0].device_id : null;
    $('panel-title').textContent = email;
    $('panel-subtitle').textContent = (data.devices || []).length + ' device(s) · ' +
      (data.events || []).length + ' events shown';
    renderDeviceTabs();
    renderDeviceEvents();
    $('user-panel').hidden = false;
  }

  function renderDeviceTabs() {
    var data = state.selectedUser;
    var tabs = $('panel-device-tabs');
    tabs.innerHTML = (data.devices || []).map(function (d) {
      var active = d.device_id === state.selectedDevice ? ' active' : '';
      return '<button type="button" class="device-tab' + active + '" data-device="' +
        esc(d.device_id) + '">' + esc(deviceLabel(d)) + '</button>';
    }).join('');
    tabs.querySelectorAll('.device-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.selectedDevice = btn.getAttribute('data-device');
        renderDeviceTabs();
        renderDeviceEvents();
      });
    });
    var dev = (data.devices || []).find(function (d) { return d.device_id === state.selectedDevice; });
    if (dev) {
      var i = dev.device_info || {};
      var g = dev.geo_info || {};
      $('panel-device-info').innerHTML =
        '<b>Device</b> ' + esc(i.device_type || '—') + ' · ' + esc(i.os || '—') + ' · ' + esc(i.browser || '—') + '<br>' +
        '<b>Screen</b> ' + esc(i.screen || '—') + ' · viewport ' + esc(i.viewport || '—') + ' · DPR ' + esc(i.dpr == null ? '—' : i.dpr) + '<br>' +
        '<b>Cores / Memory</b> ' + esc(i.cores == null ? '—' : i.cores) + ' / ' + esc(i.memory_gb == null ? '—' : i.memory_gb + ' GB') + '<br>' +
        '<b>Location</b> ' + esc([g.city, g.region, g.country].filter(Boolean).join(', ') || '—') +
        (g.ip ? '<br><b>IP</b> ' + esc(g.ip) : '') +
        (g.isp ? '<br><b>ISP / ASN</b> ' + esc(g.isp) + (g.asn ? ' (AS' + esc(g.asn) + ')' : '') : '') + '<br>' +
        '<b>Timezone</b> ' + esc(i.timezone || '—') + ' · <b>Language</b> ' + esc(i.language || '—') + '<br>' +
        '<b>Events</b> ' + dev.event_count + ' · <b>Logins</b> ' + dev.login_count + '<br>' +
        '<b>First / Last seen</b> ' + fmtDate(dev.first_seen) + ' → ' + fmtDate(dev.last_seen);
    }
  }

  function renderDeviceEvents() {
    var data = state.selectedUser;
    var events = (data.events || []).filter(function (e) { return e.device_id === state.selectedDevice; });
    var html = events.map(eventItemHtml).join('') ||
      '<p class="muted">No events on this device.</p>';
    $('panel-events').innerHTML = html;
    bindExpandable($('panel-events'));
  }

  function closePanel() {
    $('user-panel').hidden = true;
    state.selectedUser = null;
    state.selectedDevice = null;
  }
  $('panel-close').addEventListener('click', closePanel);

  // ---- Live feed ------------------------------------------------------------
  async function loadLive() {
    var data = await apiGet('/api/admin/live?limit=100');
    state.liveEvents = data.events || [];
    var types = Array.from(new Set(state.liveEvents.map(function (e) { return e.event_name; }))).sort();
    var select = $('live-filter');
    var current = select.value;
    select.innerHTML = '<option value="">All event types</option>' +
      types.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('');
    select.value = current && types.includes(current) ? current : '';
    renderLive();
  }

  function renderLive() {
    var filter = $('live-filter').value;
    var events = state.liveEvents.filter(function (e) { return !filter || e.event_name === filter; });
    $('live-count').textContent = events.length + ' event(s)';
    $('live-tbody').innerHTML = events.map(function (e) {
      var who = e.user_email || ('anon · ' + String(e.device_id).slice(0, 8));
      var payload = {
        metadata: e.metadata || {},
        device_info: e.device_info || {},
        geo_info: e.geo_info || {},
        user_id: e.user_id,
        device_id: e.device_id,
        tab_session_id: e.tab_session_id,
      };
      return '<tr><td>' + fmtDate(e.created_at) + '</td>' +
        '<td>' + esc(e.event_name) + '</td>' +
        '<td>' + esc(who) + '</td>' +
        '<td>' + esc(e.page_path || '—') + '</td>' +
        '<td><button type="button" class="btn ghost expand-btn">Details</button>' +
        '<div class="event-json" style="display:none;white-space:pre-wrap;text-align:left">' +
        esc(JSON.stringify(payload, null, 2)) + '</div></td></tr>';
    }).join('') || '<tr><td colspan="5" class="muted">No events yet.</td></tr>';
    $('live-tbody').querySelectorAll('.expand-btn').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var detail = btn.nextElementSibling;
        detail.style.display = detail.style.display === 'none' ? 'block' : 'none';
      });
    });
  }

  $('live-filter').addEventListener('change', renderLive);

  // ---- Boot -----------------------------------------------------------------
  if (state.token && state.workerUrl) {
    showDashboard();
  } else {
    showLogin('');
  }
})();
