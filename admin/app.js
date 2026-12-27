(function () {
  'use strict';

  // Boot indicator: flips from "Loading…" to "Ready" as the very first step,
  // so a stuck "Loading…" means this script did not execute (e.g. blocked).
  try {
    var bootStatus = document.getElementById('boot-status');
    if (bootStatus) bootStatus.textContent = 'Ready';
  } catch (e) { /* ignore */ }

  // Zero-build admin dashboard. All API calls are same-origin relative
  // paths (/api/admin/*); the Cloudflare Pages Function in
  // functions/api/admin/[[path]].js proxies them to the Worker using the
  // server-side WORKER_URL Pages secret. No Worker URL ever appears in
  // client JS, and the admin password is verified server-side
  // (Worker secret ADMIN_PASSWORD).
  var TOKEN_KEY = 'vocl_admin_token';
  var REFRESH_MS = 15000;

  // Brave Shields / strict privacy settings can throw on Web Storage access.
  // Never let that kill the script before event listeners bind.
  function safeSessionGet(key) {
    try { return sessionStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function safeSessionSet(key, value) {
    try { sessionStorage.setItem(key, value); } catch (e) { /* in-memory only */ }
  }
  function safeSessionRemove(key) {
    try { sessionStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  var state = {
    token: safeSessionGet(TOKEN_KEY),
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
  function apiUrl(path) { return path; }
  function authHeaders() {
    return { Authorization: 'Bearer ' + state.token, 'Content-Type': 'application/json' };
  }

  // Parse a response as JSON without throwing on HTML error pages etc.
  async function readJsonSafe(res) {
    var text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    try {
      return { data: JSON.parse(text), snippet: '' };
    } catch (e) {
      return {
        data: {},
        snippet: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160),
      };
    }
  }

  function showLoginError(message) {
    var el = $('login-error');
    el.textContent = message;
    el.hidden = false;
    el.style.display = 'block';
  }

  function clearLoginError() {
    var el = $('login-error');
    el.textContent = '';
    el.hidden = true;
    el.style.display = 'none';
  }

  function showLogin(error) {
    stopAutoRefresh();
    $('login-view').hidden = false;
    $('dashboard-view').hidden = true;
    if (error) {
      showLoginError(error);
    } else {
      clearLoginError();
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
      safeSessionRemove(TOKEN_KEY);
      showLogin('Session expired. Please sign in again.');
      throw new Error('Unauthorized');
    }
    var parsed = await readJsonSafe(res);
    if (!res.ok) {
      throw new Error(
        'Request failed (HTTP ' + res.status + (parsed.snippet ? ': ' + parsed.snippet : '') + ')'
      );
    }
    return parsed.data;
  }

  // ---- Login / logout -------------------------------------------------------
  // Form submit handles both the Sign in click and pressing Enter.
  function bindLoginForm() {
  $('login-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var password = $('admin-password').value;
    var btn = $('signin-btn');
    clearLoginError();
    if (!password) {
      showLoginError('Enter the admin password.');
      $('admin-password').focus();
      return;
    }
    btn.disabled = true;
    var originalLabel = btn.textContent;
    btn.textContent = 'Signing in…';
    var startedAt = Date.now();
    try {
      var res = await fetch(apiUrl('/api/admin/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: password }),
      });
      var parsed = await readJsonSafe(res);
      var data = parsed.data || {};
      if (!res.ok || !data.token) {
        showLoginError(
          data.error ||
            'Sign-in failed (HTTP ' +
              res.status +
              (parsed.snippet ? ': ' + parsed.snippet : ' ' + res.statusText) +
              ')'
        );
        return;
      }
      state.token = data.token;
      safeSessionSet(TOKEN_KEY, data.token);
      $('admin-password').value = '';
      showDashboard();
    } catch (err) {
      showLoginError(
        'Network error — could not reach the admin proxy. Check your connection and try again.'
      );
    } finally {
      // Keep "Signing in…" visible briefly so the click/Enter feedback is
      // perceptible even when the proxy responds very fast.
      var waitMs = Math.max(0, 600 - (Date.now() - startedAt));
      if (waitMs > 0) await new Promise(function (r) { setTimeout(r, waitMs); });
      btn.disabled = false;
      btn.textContent = originalLabel;
    }
  });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindLoginForm);
  } else {
    bindLoginForm();
  }

  $('logout-btn').addEventListener('click', function () {
    state.token = '';
    safeSessionRemove(TOKEN_KEY);
    closePanel();
    showLogin('');
  });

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
  if (state.token) {
    showDashboard();
  } else {
    showLogin('');
  }
})();
