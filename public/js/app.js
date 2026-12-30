document.addEventListener('DOMContentLoaded', () => {
  const i18n = window.GirlSafeI18n;
  const api = window.GirlSafeApi;
  const esc = api.escapeHtml;

  const state = {
    currentView: 'dashboard',
    admin: null,
    students: [],
    trackedStudents: [],
    safeZone: null,
    simulation: { running: false },
    hardware: null,
    alerts: [],
    history: [],
    documents: [],
    activities: [],
    activitySummary: { totalActivities: 0, upcomingCount: 0, ongoingCount: 0, completedCount: 0, totalPoints: 0 },
    activityLeaderboard: [],
    activityCategoryFilter: '',
    loginLogs: [],
    lastLoginAt: '',
    deviceGpsWatchId: null,
    selectedStudentId: null,
    pickedCoords: null,
    pollTimer: null,
    lastKnownAlertId: 0
  };

  // Three clean Leaflet map contexts so each tab renders crisply
  const maps = {
    dashboard: { map: null, markers: new Map(), trails: new Map(), circle: null },
    tracking: { map: null, markers: new Map(), trails: new Map(), circle: null },
    safezone: { map: null, markers: new Map(), trails: new Map(), circle: null }
  };

  const KARNATAKA_LOCATIONS = (window.GirlSafeSchools || []).map((s) => ({
    region: s.region,
    schoolName: s.name,
    name: `${s.name} — ${s.location}`,
    locationOnly: s.location,
    lat: s.lat,
    lng: s.lng
  }));

  function populateKarnatakaLocationSelects() {
    const regions = ['Anekal Taluk', 'Bengaluru Urban', 'Bengaluru Rural'];
    const groupsHtml = regions
      .map((reg) => {
        const items = KARNATAKA_LOCATIONS
          .map((loc, idx) => ({ loc, idx }))
          .filter((x) => x.loc.region === reg);
        if (items.length === 0) return '';
        return `<optgroup label="${esc(reg)}">${items
          .map((x) => `<option value="${x.idx}">${esc(x.loc.name)}</option>`)
          .join('')}</optgroup>`;
      })
      .join('');
    const optionsHtml = `<option value="">${esc(i18n.t('karnatakaPresetOption'))}</option>` + groupsHtml;
    document.querySelectorAll('.karnataka-preset-select').forEach((sel) => {
      const prev = sel.value;
      sel.innerHTML = optionsHtml;
      if (prev) sel.value = prev;
    });
  }

  function startLiveIstClock() {
    const el = document.getElementById('liveIstClock');
    if (!el) return;
    const tick = () => {
      try {
        el.textContent = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true
        }).format(new Date()) + ' IST';
      } catch {
        el.textContent = new Date().toLocaleTimeString();
      }
    };
    tick();
    setInterval(tick, 1000);
  }
  startLiveIstClock();

  // Initialize language right away
  i18n.setLang(i18n.getLang());
  populateKarnatakaLocationSelects();

  // ==================== TOASTS & BILINGUAL HELPERS ====================
  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 4500);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return Promise.resolve();
  }

  function alertStatusLabel(status) {
    if (status === 'ACTIVE') return i18n.t('alertStatusActive');
    if (status === 'ACKNOWLEDGED') return i18n.t('alertStatusAcknowledged');
    return i18n.t('alertStatusResolved');
  }

  function alertTypeLabel(type) {
    return type === 'SOS_EMERGENCY' ? i18n.t('alertTypeSos') : i18n.t('alertTypeBreach');
  }

  function sourceBadgeHtml(source) {
    const isHardware = source === 'ESP32_NEO6M' || source === 'HARDWARE_SOS_BUTTON';
    const cls = isHardware ? 'badge-safe' : 'badge-purple';
    const txt = isHardware ? i18n.t('sourceHardwareBadge') : i18n.t('sourceDemoBadge');
    return `<span class="badge ${cls}">${esc(txt)}</span>`;
  }

  function zoneBadgeHtml(inside) {
    if (inside) {
      return `<span class="badge badge-safe">${esc(i18n.t('insideSafeZone'))}</span>`;
    }
    return `<span class="badge badge-warning">${esc(i18n.t('outsideSafeZone'))}</span>`;
  }

  function renderBadgesHtml(badgesStr) {
    if (!badgesStr || typeof badgesStr !== 'string') return '';
    return badgesStr
      .split(',')
      .map((b) => b.trim())
      .filter(Boolean)
      .map((b) => `<span class="badge badge-pink" style="margin:2px 2px 0 0;">&#127941; ${esc(b)}</span>`)
      .join('');
  }

  function formatAlertMessage(alert) {
    if (alert.alert_type === 'SOS_EMERGENCY') {
      return `${i18n.t('alertTypeSos')}: ${alert.student_name} (${alert.student_code})`;
    }
    return `${i18n.t('demoWarningBadge')}: ${alert.student_name} - ${i18n.t('outsideSafeZone')}`;
  }

  function genderLabel(gender) {
    if (gender === 'Boy') return i18n.t('genderBoy');
    if (gender === 'Other') return i18n.t('genderOther');
    return i18n.t('genderGirl');
  }

  function institutionLabel(inst) {
    return inst === 'College' ? i18n.t('instCollege') : i18n.t('instSchool');
  }

  function activityCategoryLabel(cat) {
    const map = {
      SPORTS: i18n.t('catSports'),
      CULTURAL: i18n.t('catCultural'),
      STEM_TECH: i18n.t('catStem'),
      NCC_NSS: i18n.t('catNcc'),
      ARTS_DEBATE: i18n.t('catArts'),
      FIELD_TRIP: i18n.t('catTrip')
    };
    return map[cat] || cat;
  }

  function activityStatusLabel(status) {
    if (status === 'ONGOING') return i18n.t('actStatusOngoing');
    if (status === 'COMPLETED') return i18n.t('actStatusCompleted');
    return i18n.t('actStatusUpcoming');
  }

  // ==================== NAVIGATION & MOBILE DRAWER ====================
  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarBackdrop').classList.remove('open');
  }

  function switchView(viewName) {
    state.currentView = viewName;
    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
    });
    document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });
    closeMobileSidebar();

    if (viewName === 'dashboard') {
      ensureMap('dashboard', 'dashboardMap');
      setTimeout(() => maps.dashboard.map && maps.dashboard.map.invalidateSize(), 60);
    } else if (viewName === 'tracking') {
      ensureMap('tracking', 'trackingMap');
      setTimeout(() => maps.tracking.map && maps.tracking.map.invalidateSize(), 60);
      renderGpsTrackerTelemetryCard();
    } else if (viewName === 'activities') {
      loadActivities();
    } else if (viewName === 'documents') {
      loadDocuments();
    } else if (viewName === 'safezone') {
      ensureMap('safezone', 'safeZoneMap');
      setTimeout(() => maps.safezone.map && maps.safezone.map.invalidateSize(), 60);
      loadSafeZoneView();
    } else if (viewName === 'history') {
      loadHistory();
    } else if (viewName === 'settings') {
      loadHardwareStatus();
    }
  }

  document.querySelectorAll('.nav-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView(btn.getAttribute('data-view'));
    });
  });

  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarBackdrop').classList.add('open');
  });

  document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

  document.getElementById('viewZoneBreachBtn').addEventListener('click', () => {
    switchView('safezone');
  });

  document.getElementById('dashOpenActivitiesBtn').addEventListener('click', () => {
    switchView('activities');
  });

  document.getElementById('heroOpenStudentsBtn')?.addEventListener('click', () => {
    switchView('students');
  });

  document.getElementById('heroOpenEmergencyBtn')?.addEventListener('click', () => {
    switchView('emergency');
  });

  // ==================== NOTIFICATION DRAWER ====================
  function openNotifDrawer() {
    const drawer = document.getElementById('notifDrawer');
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
  }

  function closeNotifDrawer() {
    const drawer = document.getElementById('notifDrawer');
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
  }

  document.getElementById('notifBellBtn').addEventListener('click', openNotifDrawer);
  document.getElementById('closeNotifDrawerBtn').addEventListener('click', closeNotifDrawer);

  // ==================== LANGUAGE SWITCHING ====================
  function handleLanguageSwitch(targetLang) {
    if (targetLang) {
      i18n.setLang(targetLang);
    } else {
      i18n.toggleLang();
    }
    renderAll();
    showToast(i18n.t('notifyLanguageChanged'), 'success');
  }

  document.getElementById('langToggleBtn').addEventListener('click', () => handleLanguageSwitch());
  document.getElementById('setLangEnBtn').addEventListener('click', () => handleLanguageSwitch('en'));
  document.getElementById('setLangKnBtn').addEventListener('click', () => handleLanguageSwitch('kn'));

  // ==================== LEAFLET MAP ENGINE ====================
  function ensureMap(key, elementId) {
    if (typeof window.L === 'undefined') {
      return null;
    }
    const ctx = maps[key];
    if (ctx.map) {
      return ctx.map;
    }

    const center = state.safeZone
      ? [state.safeZone.latitude, state.safeZone.longitude]
      : [12.9716, 77.5946];

    const map = window.L.map(elementId, { zoomControl: true }).setView(center, 12);
    const googleStreets = window.L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      attribution: '&copy; Google Maps'
    });
    const googleHybrid = window.L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      attribution: '&copy; Google Maps'
    });
    const googleSatellite = window.L.tileLayer('https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      attribution: '&copy; Google Maps'
    });
    const osm = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    });
    googleStreets.addTo(map);
    window.L.control.layers({
      'Google Maps': googleStreets,
      'Google Satellite': googleSatellite,
      'Google Hybrid': googleHybrid,
      OpenStreetMap: osm
    }).addTo(map);

    if (key === 'safezone') {
      map.on('click', (e) => {
        document.getElementById('zoneLatInput').value = e.latlng.lat.toFixed(6);
        document.getElementById('zoneLngInput').value = e.latlng.lng.toFixed(6);
      });
    } else if (key === 'tracking') {
      map.on('click', (e) => {
        const lat = e.latlng.lat.toFixed(6);
        const lng = e.latlng.lng.toFixed(6);
        state.pickedCoords = { latitude: lat, longitude: lng };
        window.L.popup()
          .setLatLng(e.latlng)
          .setContent(`<strong>${esc(i18n.t('colLocation'))}:</strong> ${lat}, ${lng}`)
          .openOn(map);
      });
    }

    ctx.map = map;
    renderMapContext(key);
    return map;
  }

  function getInitials(name) {
    return (name || 'GS')
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }

  function isSafePhotoData(photo) {
    return typeof photo === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(photo);
  }

  function renderAvatarHtml(student, size = 'sm') {
    const cls = size === 'lg' ? 'student-avatar-lg' : 'student-avatar-sm';
    if (student && isSafePhotoData(student.photo_data)) {
      return `<img class="${cls}" src="${esc(student.photo_data)}" alt="${esc(student.student_name)}" />`;
    }
    return `<div class="${cls}">${esc(getInitials(student ? student.student_name : 'GS'))}</div>`;
  }

  function compressPhotoToDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
        reject(new Error(i18n.t('notifyPhotoInvalid')));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(i18n.t('notifyPhotoInvalid')));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error(i18n.t('notifyPhotoInvalid')));
        img.onload = () => {
          const maxSize = 400;
          let w = img.width;
          let h = img.height;
          if (w > maxSize || h > maxSize) {
            if (w >= h) {
              h = Math.round((h * maxSize) / w);
              w = maxSize;
            } else {
              w = Math.round((w * maxSize) / h);
              h = maxSize;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderMapContext(key) {
    const ctx = maps[key];
    if (!ctx || !ctx.map || typeof window.L === 'undefined') {
      return;
    }

    // Draw / update Safe Zone circle
    if (state.safeZone) {
      const z = state.safeZone;
      const circleStyle = {
        color: '#6d28d9',
        fillColor: '#38bdf8',
        fillOpacity: 0.14,
        weight: 2.5,
        dashArray: z.is_active ? null : '6 6'
      };
      if (ctx.circle) {
        ctx.circle.setLatLng([z.latitude, z.longitude]);
        ctx.circle.setRadius(z.radius_meters);
        ctx.circle.setStyle(circleStyle);
      } else {
        ctx.circle = window.L.circle([z.latitude, z.longitude], {
          ...circleStyle,
          radius: z.radius_meters
        }).addTo(ctx.map);
      }
      ctx.circle.bindTooltip(`${esc(z.zone_name)} (${z.radius_meters}${i18n.t('metersUnit')})`);
    }

    const activeIds = new Set();

    for (const s of state.trackedStudents) {
      if (!s.location) continue;
      const latNum = Number(s.location.latitude);
      const lngNum = Number(s.location.longitude);
      if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) continue;
      activeIds.add(s.id);

      const latLng = [latNum, lngNum];
      const hasSos = s.activeAlert && s.activeAlert.alert_type === 'SOS_EMERGENCY';
      const isOutside = s.location.inside_safe_zone === 0;
      const pinClass = hasSos ? 'pin-sos' : isOutside ? 'pin-outside' : 'pin-safe';

      const pinContent = isSafePhotoData(s.photo_data)
        ? `<img src="${esc(s.photo_data)}" alt="${esc(s.student_name)}" />`
        : esc(getInitials(s.student_name));

      const icon = window.L.divIcon({
        className: '',
        html: `<div class="student-map-pin ${pinClass}">${pinContent}</div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
        popupAnchor: [0, -19]
      });

      const popupHtml = `
        <div style="min-width: 215px;">
          <div class="popup-photo-head">
            ${renderAvatarHtml(s, 'sm')}
            <div>
              <strong>${esc(s.student_name)}</strong> (${esc(s.student_code)})<br/>
              <small>${esc(s.class_name)}</small>
            </div>
          </div>
          <div style="margin: 6px 0;">
            ${sourceBadgeHtml(s.location.source)}
            ${zoneBadgeHtml(s.location.inside_safe_zone === 1)}
          </div>
          <small><strong>${esc(s.location.location_details || 'Karnataka, India')}</strong></small><br/>
          <small>${esc(i18n.t('colLatitude'))}: ${latNum.toFixed(6)}</small><br/>
          <small>${esc(i18n.t('colLongitude'))}: ${lngNum.toFixed(6)}</small><br/>
          <small>${esc(i18n.t('distanceFromCenter'))}: ${s.location.distance_meters ?? 0} ${esc(i18n.t('metersUnit'))}</small><br/>
          <a href="https://www.google.com/maps?q=${latNum},${lngNum}" target="_blank" rel="noopener" class="gmap-link-pill">&#127757; ${esc(i18n.t('openGoogleMapsBtn'))} &#8599;</a>
        </div>
      `;

      if (ctx.markers.has(s.id)) {
        const marker = ctx.markers.get(s.id);
        marker.setLatLng(latLng);
        marker.setIcon(icon);
        marker.setPopupContent(popupHtml);
      } else {
        const marker = window.L.marker(latLng, { icon }).addTo(ctx.map);
        marker.bindPopup(popupHtml);
        ctx.markers.set(s.id, marker);
      }

      // Draw recent movement trail
      if (Array.isArray(s.trail) && s.trail.length > 1) {
        const points = s.trail.map((pt) => [pt.latitude, pt.longitude]);
        if (ctx.trails.has(s.id)) {
          ctx.trails.get(s.id).setLatLngs(points);
        } else {
          const line = window.L.polyline(points, {
            color: hasSos ? '#e11d48' : isOutside ? '#ec4899' : '#7c3aed',
            weight: 2.5,
            opacity: 0.65,
            dashArray: '4 5'
          }).addTo(ctx.map);
          ctx.trails.set(s.id, line);
        }
      }
    }

    // Remove stale markers for deleted/inactive students
    for (const [id, marker] of ctx.markers.entries()) {
      if (!activeIds.has(id)) {
        ctx.map.removeLayer(marker);
        ctx.markers.delete(id);
      }
    }
    for (const [id, line] of ctx.trails.entries()) {
      if (!activeIds.has(id)) {
        ctx.map.removeLayer(line);
        ctx.trails.delete(id);
      }
    }
  }

  function renderAllMaps() {
    renderMapContext('dashboard');
    renderMapContext('tracking');
    renderMapContext('safezone');
  }

  // ==================== DATA LOADING ====================
  async function loadDashboardAndTracking() {
    const [summaryRes, liveRes] = await Promise.all([
      api.request('/api/dashboard/summary'),
      api.request('/api/tracking/live')
    ]);

    state.safeZone = liveRes.safeZone || summaryRes.safeZone;
    state.simulation = liveRes.simulation || summaryRes.simulation;
    state.hardware = summaryRes.hardware;
    state.trackedStudents = liveRes.students || [];
    state.alerts = summaryRes.recentAlerts || [];
    if (Array.isArray(summaryRes.recentLogins)) {
      state.loginLogs = summaryRes.recentLogins;
      const latest = state.loginLogs.find((l) => l.status === 'SUCCESS');
      if (latest) state.lastLoginAt = latest.login_at;
      renderLoginLogs();
    }

    // Update KPI Cards
    document.getElementById('kpiTotalStudents').textContent = summaryRes.metrics.totalStudents;
    document.getElementById('kpiActiveStudents').textContent = summaryRes.metrics.activeStudents;
    document.getElementById('kpiEmergencyAlerts').textContent = summaryRes.metrics.emergencyAlerts;
    document.getElementById('kpiSafeStudents').textContent = summaryRes.metrics.safeStudents;

    // Update outside safe zone warning banner
    const outsideBanner = document.getElementById('globalOutsideWarning');
    outsideBanner.classList.toggle('hidden', summaryRes.metrics.outsideSafeZoneCount === 0);

    // Update Demo vs Hardware pill
    const pill = document.getElementById('globalDemoPill');
    const pillText = document.getElementById('globalDemoText');
    const isConnected = Boolean(liveRes.hardwareConnected);
    pill.classList.toggle('hardware-live', isConnected);
    pillText.textContent = isConnected
      ? i18n.t('hardwareConnectedBanner')
      : i18n.t('demoBanner');

    // Notify on brand new alert detected during polling
    if (state.alerts.length > 0) {
      const topAlert = state.alerts[0];
      if (state.lastKnownAlertId > 0 && topAlert.id > state.lastKnownAlertId && topAlert.status === 'ACTIVE') {
        showToast(formatAlertMessage(topAlert), topAlert.alert_type === 'SOS_EMERGENCY' ? 'error' : 'warning');
      }
      state.lastKnownAlertId = Math.max(state.lastKnownAlertId, topAlert.id);
    }

    updateAlertBadges(summaryRes.metrics.emergencyAlerts);
    renderSimulationBadges();
    renderAllMaps();
    renderAlertsFeeds();
    renderGpsTrackerTelemetryCard();
    renderLiveTelemetryTable();
  }

  async function loadActivities() {
    const params = new URLSearchParams();
    if (state.activityCategoryFilter) {
      params.set('category', state.activityCategoryFilter);
    }
    const res = await api.request(`/api/activities?${params.toString()}`);
    state.activities = res.activities || [];
    state.activitySummary = res.summary || state.activitySummary;
    state.activityLeaderboard = res.leaderboard || [];
    renderActivitiesSection();
    renderDashboardActivities();
  }

  async function loadStudents() {
    const search = document.getElementById('studentSearchInput').value.trim();
    const status = document.getElementById('studentStatusFilter').value;
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (status) params.set('status', status);

    const res = await api.request(`/api/students?${params.toString()}`);
    state.students = res.students || [];
    populateStudentSelectors();
    renderChildrenPhotoSpace();
    renderStudentsTable();
  }

  async function loadAlerts() {
    const status = document.getElementById('alertStatusFilter').value;
    const params = new URLSearchParams({ limit: '100' });
    if (status) params.set('status', status);

    const res = await api.request(`/api/alerts?${params.toString()}`);
    state.alerts = res.alerts || [];
    renderAlertsTable();
    renderAlertsFeeds();
  }

  async function loadHistory() {
    const studentId = document.getElementById('historyStudentFilter').value;
    const date = document.getElementById('historyDateFilter').value;
    const params = new URLSearchParams({ limit: '120' });
    if (studentId) params.set('studentId', studentId);
    if (date) params.set('date', date);

    const res = await api.request(`/api/tracking/history?${params.toString()}`);
    state.history = res.history || [];
    renderHistoryTable();
  }

  async function loadSafeZoneView() {
    const res = await api.request('/api/safe-zones');
    const zone = res.activeSafeZone;
    if (zone) {
      state.safeZone = zone;
      document.getElementById('safeZoneIdInput').value = zone.id;
      document.getElementById('zoneNameInput').value = zone.zone_name;
      document.getElementById('zoneLatInput').value = zone.latitude;
      document.getElementById('zoneLngInput').value = zone.longitude;
      document.getElementById('zoneRadiusInput').value = zone.radius_meters;
      document.getElementById('zoneActiveInput').checked = zone.is_active === 1;
    }
    renderSafeZoneStatusTable(res.studentStatuses || []);
    renderMapContext('safezone');
  }

  async function loadHardwareStatus() {
    const res = await api.request('/api/hardware/status');
    state.hardware = res;
    renderHardwarePanel();
  }

  function docTypeLabel(type) {
    const map = {
      CERTIFICATE: i18n.t('docTypeCertificate'),
      ID_CARD: i18n.t('docTypeIdCard'),
      MEDICAL: i18n.t('docTypeMedical'),
      PERMISSION_SLIP: i18n.t('docTypePermission'),
      PARENT_ID: i18n.t('docTypeParentId'),
      OTHER: i18n.t('docTypeOther')
    };
    return map[type] || type;
  }

  async function loadDocuments() {
    const studentId = document.getElementById('docStudentFilter')?.value || '';
    const docType = document.getElementById('docTypeFilter')?.value || '';
    const params = new URLSearchParams();
    if (studentId) params.set('studentId', studentId);
    if (docType) params.set('docType', docType);

    const res = await api.request(`/api/documents?${params.toString()}`);
    state.documents = res.documents || [];
    renderDocumentsTable();
  }

  function renderDocumentsTable() {
    const tbody = document.getElementById('documentsTableBody');
    const badge = document.getElementById('docsCountBadge');
    if (badge) badge.textContent = state.documents.length;
    if (!tbody) return;

    if (state.documents.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">${esc(i18n.t('noDocumentsFound'))}</td></tr>`;
      return;
    }

    tbody.innerHTML = state.documents
      .map((d) => {
        const sizeKb = Math.max(1, Math.round((d.file_size || 0) / 1024));
        return `
          <tr>
            <td><strong>${esc(d.student_name)}</strong><br/><small>${esc(d.student_code)}</small></td>
            <td>
              <strong>${esc(d.title)}</strong><br/>
              <small style="color:var(--text-muted);">${esc(d.file_name)} (${sizeKb} KB)</small>
              ${d.notes ? `<div style="font-size:0.76rem;color:var(--purple-800);margin-top:3px;">${esc(d.notes)}</div>` : ''}
            </td>
            <td><span class="badge badge-purple">${esc(docTypeLabel(d.doc_type))}</span></td>
            <td>${esc(d.issued_by || '--')}</td>
            <td>${esc(d.issued_date || '--')}</td>
            <td>
              <div class="action-group">
                <a href="/api/documents/${d.id}/download" target="_blank" rel="noopener" class="btn btn-blue btn-sm">${esc(i18n.t('downloadBtn'))}</a>
                <button type="button" class="btn btn-danger-outline btn-sm doc-del-btn" data-id="${d.id}">${esc(i18n.t('deleteBtn'))}</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  // ==================== RENDERING ====================
  function updateAlertBadges(activeCount) {
    const sideBadge = document.getElementById('sidebarAlertBadge');
    const topBadge = document.getElementById('notifCountBadge');
    if (activeCount > 0) {
      sideBadge.textContent = activeCount;
      topBadge.textContent = activeCount;
      sideBadge.classList.remove('hidden');
      topBadge.classList.remove('hidden');
    } else {
      sideBadge.classList.add('hidden');
      topBadge.classList.add('hidden');
    }
  }

  function renderSimulationBadges() {
    const running = Boolean(state.simulation && state.simulation.running);
    const label = running ? i18n.t('simRunning') : i18n.t('simStopped');
    const cls = running ? 'badge badge-safe' : 'badge badge-blue';

    ['dashSimStatusBadge', 'trackSimStatusBadge'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.className = cls;
        el.textContent = label;
      }
    });
  }

  function populateStudentSelectors() {
    const activeStudents = state.students.filter((s) => s.status === 'ACTIVE');
    const simSel = document.getElementById('simStudentSelect');
    const sosSel = document.getElementById('sosStudentSelect');
    const histSel = document.getElementById('historyStudentFilter');
    const locSel = document.getElementById('locationStudentSelect');
    const actSel = document.getElementById('activityStudentSelect');
    const docSel = document.getElementById('docStudentSelect');
    const docFilterSel = document.getElementById('docStudentFilter');

    const prevSim = simSel.value || (state.selectedStudentId ? String(state.selectedStudentId) : '');
    const prevSos = sosSel.value;
    const prevHist = histSel.value;
    const prevLoc = locSel ? locSel.value : '';
    const prevAct = actSel ? actSel.value : '';
    const prevDoc = docSel ? docSel.value : '';
    const prevDocFilter = docFilterSel ? docFilterSel.value : '';

    const optionsHtml = activeStudents
      .map(
        (s) =>
          `<option value="${s.id}">${esc(s.student_name)} (${esc(s.student_code)})</option>`
      )
      .join('');

    simSel.innerHTML = optionsHtml || '<option value="">--</option>';
    sosSel.innerHTML = optionsHtml || '<option value="">--</option>';
    const allOptionsHtml =
      state.students
        .map((s) => `<option value="${s.id}">${esc(s.student_name)} (${esc(s.student_code)})</option>`)
        .join('') || '<option value="">--</option>';
    if (locSel) locSel.innerHTML = allOptionsHtml;
    if (actSel) actSel.innerHTML = allOptionsHtml;
    if (docSel) docSel.innerHTML = allOptionsHtml;
    const allFilterHtml =
      `<option value="">${esc(i18n.t('allStudentsOption'))}</option>` +
      state.students
        .map((s) => `<option value="${s.id}">${esc(s.student_name)} (${esc(s.student_code)})</option>`)
        .join('');
    histSel.innerHTML = allFilterHtml;
    if (docFilterSel) docFilterSel.innerHTML = allFilterHtml;

    if (prevSim && activeStudents.some((s) => String(s.id) === prevSim)) {
      simSel.value = prevSim;
    }
    if (prevSos && activeStudents.some((s) => String(s.id) === prevSos)) {
      sosSel.value = prevSos;
    }
    if (locSel && prevLoc && state.students.some((s) => String(s.id) === prevLoc)) {
      locSel.value = prevLoc;
    }
    if (actSel && prevAct && state.students.some((s) => String(s.id) === prevAct)) {
      actSel.value = prevAct;
    }
    if (docSel && prevDoc && state.students.some((s) => String(s.id) === prevDoc)) {
      docSel.value = prevDoc;
    }
    if (docFilterSel && prevDocFilter) {
      docFilterSel.value = prevDocFilter;
    }
    if (prevHist) {
      histSel.value = prevHist;
    }
    if (!state.selectedStudentId && activeStudents.length > 0) {
      state.selectedStudentId = activeStudents[0].id;
    }
  }

  function renderAlertCardsHtml(alerts) {
    if (!alerts || alerts.length === 0) {
      return `<p style="color: var(--text-muted); font-size: 0.9rem;">${esc(i18n.t('notificationsEmpty'))}</p>`;
    }

    return alerts
      .map((a) => {
        const typeCls = a.status === 'RESOLVED' ? 'resolved' : a.alert_type === 'SOS_EMERGENCY' ? 'sos' : 'warning';
        const statusBadgeCls =
          a.status === 'ACTIVE'
            ? 'badge-danger'
            : a.status === 'ACKNOWLEDGED'
            ? 'badge-warning'
            : 'badge-safe';
        const coords =
          a.latitude !== null && a.longitude !== null
            ? `${Number(a.latitude).toFixed(5)}, ${Number(a.longitude).toFixed(5)}`
            : '--';

        return `
          <div class="alert-item ${typeCls}">
            <div class="alert-item-top">
              <strong>${esc(a.student_name)} (${esc(a.student_code)})</strong>
              <span class="badge ${statusBadgeCls}">${esc(alertStatusLabel(a.status))}</span>
            </div>
            <div style="font-size: 0.86rem; font-weight: 600; margin-bottom: 5px;">
              ${esc(alertTypeLabel(a.alert_type))}
            </div>
            <div class="alert-item-meta">
              <span>&#128197; ${esc(a.created_at)}</span>
              <span>&#128205; ${esc(coords)}</span>
              ${sourceBadgeHtml(a.source)}
            </div>
            ${
              a.status !== 'RESOLVED'
                ? `<div class="action-group">
                    ${
                      a.status === 'ACTIVE'
                        ? `<button type="button" class="btn btn-outline btn-sm alert-ack-btn" data-id="${a.id}">${esc(i18n.t('acknowledgeBtn'))}</button>`
                        : ''
                    }
                    <button type="button" class="btn btn-primary btn-sm alert-resolve-btn" data-id="${a.id}">${esc(i18n.t('resolveBtn'))}</button>
                  </div>`
                : ''
            }
          </div>
        `;
      })
      .join('');
  }

  function renderAlertsFeeds() {
    const html = renderAlertCardsHtml(state.alerts.slice(0, 10));
    document.getElementById('dashboardAlertsFeed').innerHTML = html;
    document.getElementById('notifDrawerBody').innerHTML = renderAlertCardsHtml(state.alerts);
  }

  let pendingPhotoStudentId = null;

  function renderChildrenPhotoSpace() {
    const grid = document.getElementById('childrenPhotoGrid');
    if (!grid) return;
    if (state.students.length === 0) {
      grid.innerHTML = `<p style="color:var(--text-muted);">${esc(i18n.t('noStudentsFound'))}</p>`;
      return;
    }
    grid.innerHTML = state.students
      .map((s) => {
        const imgHtml = isSafePhotoData(s.photo_data)
          ? `<img src="${esc(s.photo_data)}" alt="${esc(s.student_name)}" />`
          : esc(getInitials(s.student_name));
        return `
          <div class="photo-space-card">
            <div class="photo-space-frame">${imgHtml}</div>
            <div>
              <strong style="font-size:0.84rem;color:var(--purple-900);display:block;">${esc(s.student_name)}</strong>
              <small style="font-size:0.72rem;color:var(--text-muted);">${esc(s.student_code)}</small>
            </div>
            <button type="button" class="btn btn-outline btn-sm stu-photo-btn" data-id="${s.id}">&#128247; ${esc(i18n.t('changePhotoBtn'))}</button>
          </div>
        `;
      })
      .join('');
  }

  function renderStudentsTable() {
    const tbody = document.getElementById('studentsTableBody');
    if (state.students.length === 0) {
      tbody.innerHTML = `<tr><td colspan="11" style="text-align:center;color:var(--text-muted);">${esc(i18n.t('noStudentsFound'))}</td></tr>`;
      return;
    }

    tbody.innerHTML = state.students
      .map((s) => {
        const loc = s.latest_location;
        const inside = loc ? loc.inside_safe_zone === 1 : true;
        const locDetails = loc && loc.location_details ? loc.location_details : '';
        const locText = loc
          ? `${Number(loc.latitude).toFixed(4)}, ${Number(loc.longitude).toFixed(4)}`
          : '--';
        const statusBadge =
          s.status === 'ACTIVE'
            ? `<span class="badge badge-blue">${esc(i18n.t('statusActive'))}</span>`
            : `<span class="badge badge-pink">${esc(i18n.t('statusInactive'))}</span>`;
        const permUrl = s.scan_token
          ? `${window.location.origin}/p/${encodeURIComponent(s.scan_token)}`
          : '';

        return `
          <tr>
            <td><strong>${esc(s.student_code)}</strong></td>
            <td>
              <div class="student-cell">
                ${renderAvatarHtml(s, 'sm')}
                <div>
                  <div><strong>${esc(s.student_name)}</strong></div>
                  <span class="badge badge-purple">${esc(institutionLabel(s.institution_level))}</span>
                  ${s.institution_name ? `<div style="font-size:0.75rem;color:var(--text-muted);margin-top:2px;">${esc(s.institution_name)}</div>` : ''}
                  ${s.extra_info ? `<div style="font-size:0.73rem;color:var(--purple-800);margin-top:2px;max-width:240px;">${esc(s.extra_info)}</div>` : ''}
                </div>
              </div>
            </td>
            <td>${esc(genderLabel(s.gender))}</td>
            <td>${esc(s.class_name)}</td>
            <td>
              ${s.grade ? `<span class="badge badge-safe">${esc(s.grade)}</span>` : '<span style="color:var(--text-muted);">--</span>'}
              ${s.marks ? `<div style="font-size:0.76rem;color:var(--text-muted);margin-top:3px;font-weight:600;">${esc(s.marks)}</div>` : ''}
              ${s.badges ? `<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:2px;">${renderBadgesHtml(s.badges)}</div>` : ''}
            </td>
            <td>
              <div><strong>${esc(s.father_name || s.parent_name)}</strong></div>
              ${s.mother_name ? `<small style="color:var(--text-muted);">${esc(s.mother_name)}</small>` : ''}
            </td>
            <td>
              <div>${esc(s.phone_number)}</div>
              ${s.mother_phone ? `<small style="color:var(--text-muted);">${esc(s.mother_phone)}</small>` : ''}
            </td>
            <td>
              <div style="font-size:0.82rem;font-weight:600;color:var(--purple-900);">${esc(locDetails || '--')}</div>
              <small style="color:var(--text-muted);">${esc(locText)}</small>
              ${loc ? `<br/><a href="https://www.google.com/maps?q=${Number(loc.latitude)},${Number(loc.longitude)}" target="_blank" rel="noopener" class="gmap-link-pill">&#127757; ${esc(i18n.t('openGoogleMapsBtn'))} &#8599;</a>` : ''}
            </td>
            <td>${zoneBadgeHtml(inside)}</td>
            <td>${statusBadge}</td>
            <td>
              <div class="action-group">
                <button type="button" class="btn btn-outline btn-sm stu-view-btn" data-id="${s.id}">${esc(i18n.t('viewBtn'))}</button>
                <button type="button" class="btn btn-outline btn-sm stu-photo-btn" data-id="${s.id}">&#128247; ${esc(i18n.t('changePhotoBtn'))}</button>
                <button type="button" class="btn btn-blue btn-sm stu-locate-btn" data-id="${s.id}">${esc(i18n.t('locateBtn'))}</button>
                ${permUrl ? `<button type="button" class="btn btn-pink btn-sm stu-link-btn" data-url="${esc(permUrl)}">&#128279; ${esc(i18n.t('permLinkBtn'))}</button>` : ''}
                <button type="button" class="btn btn-outline btn-sm stu-edit-btn" data-id="${s.id}">${esc(i18n.t('editBtn'))}</button>
                <button type="button" class="btn btn-danger-outline btn-sm stu-del-btn" data-id="${s.id}">${esc(i18n.t('deleteBtn'))}</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderGpsTrackerTelemetryCard() {
    const card = document.getElementById('gpsTrackerTelemetryCard');
    if (!card) return;
    const selectedId = Number(
      document.getElementById('simStudentSelect')?.value || state.selectedStudentId
    );
    const student =
      state.trackedStudents.find((s) => s.id === selectedId) || state.trackedStudents[0];

    if (!student) {
      card.innerHTML = `<span style="color:var(--text-muted);">${esc(i18n.t('noStudentsFound'))}</span>`;
      return;
    }

    const loc = student.location;
    const gmapBtn = document.getElementById('trackerOpenGoogleMapsLink');
    if (gmapBtn && loc) {
      gmapBtn.href = `https://www.google.com/maps?q=${Number(loc.latitude)},${Number(loc.longitude)}`;
    }
    card.innerHTML = `
      <div class="tracker-student-info">
        ${renderAvatarHtml(student, 'lg')}
        <div>
          <div style="font-size:0.75rem;font-weight:800;color:var(--pink-600);text-transform:uppercase;">
            ${esc(i18n.t('trackerCardTitle'))}
          </div>
          <h3 style="color:var(--purple-900);margin:2px 0;">${esc(student.student_name)}</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <span class="badge badge-purple">${esc(student.student_code)}</span>
            <span class="badge badge-blue">${esc(genderLabel(student.gender))} &bull; ${esc(institutionLabel(student.institution_level))}</span>
            ${loc ? zoneBadgeHtml(loc.inside_safe_zone === 1) : ''}
          </div>
        </div>
      </div>

      <div class="tracker-metrics-row">
        <div class="tracker-metric-pill">
          <small>${esc(i18n.t('colLocationDetails'))}</small>
          <strong>${esc(loc && loc.location_details ? loc.location_details : '--')}</strong>
        </div>
        <div class="tracker-metric-pill">
          <small>${esc(i18n.t('colAlertCoords'))}</small>
          <strong>${loc ? `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}` : '--'}</strong>
        </div>
        <div class="tracker-metric-pill">
          <small>${esc(i18n.t('speedLabel'))}</small>
          <strong>${loc ? `${Number(loc.speed || 0).toFixed(1)} km/h` : '--'}</strong>
        </div>
        <div class="tracker-metric-pill">
          <small>${esc(i18n.t('distanceFromCenter'))}</small>
          <strong>${loc ? `${loc.distance_meters ?? 0} ${esc(i18n.t('metersUnit'))}` : '--'}</strong>
        </div>
      </div>
    `;
  }

  function renderLiveTelemetryTable() {
    const tbody = document.getElementById('liveTelemetryTableBody');
    if (!tbody) return;
    if (state.trackedStudents.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">${esc(i18n.t('noStudentsFound'))}</td></tr>`;
      return;
    }

    tbody.innerHTML = state.trackedStudents
      .map((s) => {
        const loc = s.location;
        return `
          <tr>
            <td>
              <div class="student-cell">
                ${renderAvatarHtml(s, 'sm')}
                <div><strong>${esc(s.student_name)}</strong><br/><small>${esc(s.student_code)} &bull; ${esc(institutionLabel(s.institution_level))}</small></div>
              </div>
            </td>
            <td>${esc(loc && loc.location_details ? loc.location_details : '--')}</td>
            <td>${loc ? loc.latitude.toFixed(6) : '--'}</td>
            <td>${loc ? loc.longitude.toFixed(6) : '--'}</td>
            <td>${loc ? zoneBadgeHtml(loc.inside_safe_zone === 1) : '--'}</td>
            <td>${loc ? sourceBadgeHtml(loc.source) : '--'}</td>
            <td>${loc ? esc(loc.time) : '--'}</td>
            <td>
              <button type="button" class="btn btn-sos btn-sm stu-sos-btn" data-id="${s.id}">${esc(i18n.t('navSosQuick'))}</button>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderAlertsTable() {
    const tbody = document.getElementById('alertsTableBody');
    if (state.alerts.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">${esc(i18n.t('notificationsEmpty'))}</td></tr>`;
      return;
    }

    tbody.innerHTML = state.alerts
      .map((a) => {
        const dtParts = (a.created_at || '').split(' ');
        const dateStr = a.date || dtParts[0] || '';
        const timeStr = a.time || dtParts[1] || '';
        const coords =
          a.latitude !== null && a.longitude !== null
            ? `${Number(a.latitude).toFixed(5)}, ${Number(a.longitude).toFixed(5)}`
            : '--';
        const statusCls =
          a.status === 'ACTIVE'
            ? 'badge-danger'
            : a.status === 'ACKNOWLEDGED'
            ? 'badge-warning'
            : 'badge-safe';

        return `
          <tr>
            <td><strong>${esc(a.student_name)}</strong><br/><small>${esc(a.student_code)}</small></td>
            <td>${esc(alertTypeLabel(a.alert_type))}</td>
            <td><span class="badge ${statusCls}">${esc(alertStatusLabel(a.status))}</span></td>
            <td>${esc(dateStr)}</td>
            <td>${esc(timeStr)}</td>
            <td>${esc(coords)}</td>
            <td>${sourceBadgeHtml(a.source)}</td>
            <td>
              <div class="action-group">
                ${
                  a.status === 'ACTIVE'
                    ? `<button type="button" class="btn btn-outline btn-sm alert-ack-btn" data-id="${a.id}">${esc(i18n.t('acknowledgeBtn'))}</button>`
                    : ''
                }
                ${
                  a.status !== 'RESOLVED'
                    ? `<button type="button" class="btn btn-primary btn-sm alert-resolve-btn" data-id="${a.id}">${esc(i18n.t('resolveBtn'))}</button>`
                    : '<span class="badge badge-safe">&#10003;</span>'
                }
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderHistoryTable() {
    const tbody = document.getElementById('historyTableBody');
    if (state.history.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">${esc(i18n.t('noHistoryFound'))}</td></tr>`;
      return;
    }

    tbody.innerHTML = state.history
      .map((h) => {
        return `
          <tr>
            <td><strong>${esc(h.student_name)}</strong> <small>(${esc(h.student_code)})</small></td>
            <td>${esc(h.location_details || '--')}</td>
            <td>${Number(h.latitude).toFixed(6)}</td>
            <td>${Number(h.longitude).toFixed(6)}</td>
            <td>${esc(h.date)}</td>
            <td>${esc(h.time)}</td>
            <td>${zoneBadgeHtml(h.inside_safe_zone === 1)}</td>
            <td>${sourceBadgeHtml(h.source)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function renderActivityCardHtml(act, compact = false) {
    const statusCls =
      act.status === 'COMPLETED'
        ? 'badge-safe'
        : act.status === 'ONGOING'
        ? 'badge-pink'
        : 'badge-blue';
    const hasCoords = act.latitude !== null && act.longitude !== null && act.latitude !== undefined;

    return `
      <div class="activity-card cat-${esc(act.category)}">
        <div class="activity-card-head">
          <div>
            <span class="badge badge-purple" style="margin-bottom:6px;">${esc(activityCategoryLabel(act.category))}</span>
            <h3>${esc(act.title)}</h3>
          </div>
          <span class="badge ${statusCls}">${esc(activityStatusLabel(act.status))}</span>
        </div>

        <div class="student-cell">
          ${renderAvatarHtml(act, 'sm')}
          <div>
            <strong>${esc(act.student_name)}</strong>
            <div style="font-size:0.78rem;color:var(--text-muted);">
              ${esc(act.class_name)} &bull; ${esc(institutionLabel(act.institution_level))}
            </div>
          </div>
          <span class="leader-points">+${Number(act.points || 0)} pts</span>
        </div>

        <div class="activity-meta">
          <span>&#128205; <strong>${esc(act.venue_name)}</strong></span>
          <span>&#128197; ${esc(act.activity_date)} ${act.activity_time ? `&bull; ${esc(act.activity_time)}` : ''}</span>
          ${act.achievement ? `<span>&#127942; <strong>${esc(act.achievement)}</strong></span>` : ''}
        </div>

        <div class="action-group" style="margin-top:auto;">
          ${
            hasCoords
              ? `<button type="button" class="btn btn-blue btn-sm act-map-btn" data-lat="${act.latitude}" data-lng="${act.longitude}" data-title="${esc(act.venue_name)}">&#128205; ${esc(i18n.t('viewOnTrackerBtn'))}</button>`
              : ''
          }
          ${
            !compact
              ? `
                ${
                  act.status === 'UPCOMING'
                    ? `<button type="button" class="btn btn-outline btn-sm act-status-btn" data-id="${act.id}" data-status="ONGOING">${esc(i18n.t('markOngoingBtn'))}</button>`
                    : ''
                }
                ${
                  act.status !== 'COMPLETED'
                    ? `<button type="button" class="btn btn-primary btn-sm act-status-btn" data-id="${act.id}" data-status="COMPLETED">${esc(i18n.t('markCompleteBtn'))}</button>`
                    : ''
                }
                <button type="button" class="btn btn-outline btn-sm act-edit-btn" data-id="${act.id}">${esc(i18n.t('editBtn'))}</button>
                <button type="button" class="btn btn-danger-outline btn-sm act-del-btn" data-id="${act.id}">${esc(i18n.t('deleteBtn'))}</button>
              `
              : ''
          }
        </div>
      </div>
    `;
  }

  function renderDashboardActivities() {
    const feed = document.getElementById('dashboardActivitiesFeed');
    if (!feed) return;
    if (!state.activities || state.activities.length === 0) {
      feed.innerHTML = `<p style="color:var(--text-muted);">${esc(i18n.t('noActivitiesFound'))}</p>`;
      return;
    }
    feed.innerHTML = state.activities.slice(0, 3).map((a) => renderActivityCardHtml(a, true)).join('');
  }

  function renderActivitiesSection() {
    const sum = state.activitySummary || {};
    const totalEl = document.getElementById('actTotalCount');
    if (totalEl) totalEl.textContent = sum.totalActivities || 0;
    const ongoingEl = document.getElementById('actOngoingCount');
    if (ongoingEl) ongoingEl.textContent = (sum.ongoingCount || 0) + (sum.upcomingCount || 0);
    const compEl = document.getElementById('actCompletedCount');
    if (compEl) compEl.textContent = sum.completedCount || 0;
    const ptsEl = document.getElementById('actTotalPoints');
    if (ptsEl) ptsEl.textContent = sum.totalPoints || 0;

    const lb = document.getElementById('activityLeaderboard');
    if (lb) {
      if (!state.activityLeaderboard || state.activityLeaderboard.length === 0) {
        lb.innerHTML = `<p style="color:var(--text-muted);">${esc(i18n.t('noActivitiesFound'))}</p>`;
      } else {
        lb.innerHTML = state.activityLeaderboard
          .map(
            (stu, idx) => `
            <div class="leader-item">
              <strong style="color:var(--purple-700);font-size:1.05rem;">#${idx + 1}</strong>
              ${renderAvatarHtml(stu, 'sm')}
              <div>
                <strong style="font-size:0.9rem;">${esc(stu.student_name)}</strong>
                <div style="font-size:0.75rem;color:var(--text-muted);">${esc(institutionLabel(stu.institution_level))} &bull; ${stu.activity_count}</div>
              </div>
              <span class="leader-points">${stu.total_points} pts</span>
            </div>
          `
          )
          .join('');
      }
    }

    const grid = document.getElementById('activitiesGrid');
    if (grid) {
      if (!state.activities || state.activities.length === 0) {
        grid.innerHTML = `<p style="color:var(--text-muted);">${esc(i18n.t('noActivitiesFound'))}</p>`;
      } else {
        grid.innerHTML = state.activities.map((a) => renderActivityCardHtml(a, false)).join('');
      }
    }
  }

  function renderSafeZoneStatusTable(statuses) {
    const tbody = document.getElementById('safeZoneStatusTableBody');
    if (!statuses || statuses.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">${esc(i18n.t('noStudentsFound'))}</td></tr>`;
      return;
    }

    tbody.innerHTML = statuses
      .map((s) => {
        return `
          <tr>
            <td><strong>${esc(s.student_code)}</strong></td>
            <td>${esc(s.student_name)}</td>
            <td>${s.distance_meters} ${esc(i18n.t('metersUnit'))}</td>
            <td>${zoneBadgeHtml(s.inside_safe_zone)}</td>
            <td>
              <div class="action-group">
                <button type="button" class="btn btn-pink btn-sm zone-sim-outside-btn" data-id="${s.id}">${esc(i18n.t('testOutsideBtn'))}</button>
                <button type="button" class="btn btn-outline btn-sm zone-sim-inside-btn" data-id="${s.id}">${esc(i18n.t('returnInsideBtn'))}</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderHardwarePanel() {
    if (!state.hardware) return;
    const hw = state.hardware;
    const overallBadge = document.getElementById('hardwareOverallBadge');
    overallBadge.className = hw.hardwareConnected ? 'badge badge-safe' : 'badge badge-blue';
    overallBadge.textContent = hw.hardwareConnected
      ? i18n.t('hardwareStatusConnected')
      : i18n.t('hardwareStatusReady');

    const grid = document.getElementById('hardwareModulesGrid');
    grid.innerHTML = (hw.modules || [])
      .map(
        (m) => `
        <div class="module-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <strong>${esc(m.name)}</strong>
            <span class="badge ${hw.hardwareConnected ? 'badge-safe' : 'badge-purple'}">${esc(m.status)}</span>
          </div>
          <small style="color:var(--text-muted);">Endpoint: <code>${esc(m.endpoint)}</code></small>
        </div>
      `
      )
      .join('');

    const keyInfo = hw.sampleEndpointConfig || {};
    document.getElementById('hardwareApiExample').textContent =
      `POST /api/hardware/gps\n` +
      `Header: ${keyInfo.headerName || 'x-api-key'}: ${keyInfo.demoApiKey || ''}\n` +
      `Body: {"device_id": "ESP32-SIM-001", "latitude": 12.9716, "longitude": 77.5946, "satellites": 7}`;

    const smsWrap = document.getElementById('smsQueueContainer');
    const smsList = hw.recentSmsQueue || [];
    if (smsList.length === 0) {
      smsWrap.innerHTML = `<p style="color:var(--text-muted);">${esc(i18n.t('noSmsQueued'))}</p>`;
    } else {
      smsWrap.innerHTML = smsList
        .map(
          (sms) => `
          <div class="alert-item">
            <div class="alert-item-top">
              <strong>${esc(sms.parentName)} (${esc(sms.to)})</strong>
              <span class="badge badge-blue">${esc(sms.status)}</span>
            </div>
            <div style="font-size:0.85rem;">${esc(sms.body)}</div>
            <small style="color:var(--text-muted);">${esc(sms.timestamp)}</small>
          </div>
        `
        )
        .join('');
    }
  }

  function renderLoginLogs() {
    const tbody = document.getElementById('loginLogsTableBody');
    const badge = document.getElementById('lastLoginBadge');
    if (badge && state.lastLoginAt) {
      badge.textContent = `Last: ${state.lastLoginAt}`;
    }
    if (!tbody) return;
    if (!state.loginLogs || state.loginLogs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);">--</td></tr>`;
      return;
    }
    tbody.innerHTML = state.loginLogs
      .map(
        (log) => `
        <tr>
          <td><strong>${esc(log.username)}</strong></td>
          <td>${esc(log.login_at)} IST</td>
          <td><small>${esc(log.ip_address || '--')}</small></td>
          <td><span class="badge ${log.status === 'SUCCESS' ? 'badge-safe' : 'badge-danger'}">${esc(log.status)}</span></td>
        </tr>
      `
      )
      .join('');
  }

  function renderSchoolsDirectory() {
    const listEl = document.getElementById('schoolsDirectoryList');
    if (!listEl) return;
    const region = document.getElementById('schoolRegionFilter')?.value || '';
    const q = (document.getElementById('schoolSearchInput')?.value || '').trim().toLowerCase();
    const filtered = KARNATAKA_LOCATIONS.filter((s) => {
      if (region && s.region !== region) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.locationOnly.toLowerCase().includes(q)) return false;
      return true;
    });

    listEl.innerHTML = filtered
      .map(
        (s) => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;border:1px solid var(--purple-200);background:var(--purple-50);">
          <div>
            <span class="badge badge-purple" style="margin-bottom:4px;">${esc(s.region)}</span>
            <div style="font-weight:700;color:var(--purple-900);font-size:0.88rem;">${esc(s.schoolName)}</div>
            <small style="color:var(--text-muted);">${esc(s.locationOnly)} (${s.lat.toFixed(4)}, ${s.lng.toFixed(4)})</small>
          </div>
          <a href="https://www.google.com/maps?q=${s.lat},${s.lng}" target="_blank" rel="noopener" class="gmap-link-pill" style="flex-shrink:0;">&#127757; Map &#8599;</a>
        </div>
      `
      )
      .join('');
  }

  function renderAll() {
    populateKarnatakaLocationSelects();
    renderSchoolsDirectory();
    renderLoginLogs();
    renderSimulationBadges();
    renderChildrenPhotoSpace();
    renderStudentsTable();
    renderAlertsFeeds();
    renderAlertsTable();
    renderHistoryTable();
    renderGpsTrackerTelemetryCard();
    renderLiveTelemetryTable();
    renderActivitiesSection();
    renderDashboardActivities();
    renderDocumentsTable();
    renderHardwarePanel();
    renderAllMaps();

    const pill = document.getElementById('globalDemoPill');
    const pillText = document.getElementById('globalDemoText');
    const isConnected = pill.classList.contains('hardware-live');
    pillText.textContent = isConnected ? i18n.t('hardwareConnectedBanner') : i18n.t('demoBanner');
  }

  // ==================== ACTIONS & EVENT HANDLERS ====================
  async function startSimulation() {
    try {
      await api.request('/api/tracking/simulation/start', { method: 'POST' });
      await loadDashboardAndTracking();
      showToast(i18n.t('notifySimStarted'), 'success');
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  }

  async function stopSimulation() {
    try {
      await api.request('/api/tracking/simulation/stop', { method: 'POST' });
      await loadDashboardAndTracking();
      showToast(i18n.t('notifySimStopped'), 'info');
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  }

  async function stepSimulation() {
    try {
      await api.request('/api/tracking/simulation/step', { method: 'POST', body: {} });
      await loadDashboardAndTracking();
      if (state.currentView === 'history') await loadHistory();
      if (state.currentView === 'safezone') await loadSafeZoneView();
      showToast(i18n.t('notifyLocUpdated'), 'success');
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  }

  async function toggleOutsideSafeZone(studentId, outside) {
    const targetId = Number(studentId || document.getElementById('simStudentSelect').value);
    if (!targetId) return;
    try {
      await api.request('/api/tracking/simulation/outside', {
        method: 'POST',
        body: { student_id: targetId, outside }
      });
      await loadDashboardAndTracking();
      await loadAlerts();
      if (state.currentView === 'safezone') await loadSafeZoneView();
      showToast(
        outside ? i18n.t('notifyOutsideTriggered') : i18n.t('notifyInsideReturned'),
        outside ? 'warning' : 'success'
      );
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  }

  async function triggerSos(studentId) {
    const targetId = Number(
      studentId ||
        document.getElementById('sosStudentSelect').value ||
        document.getElementById('simStudentSelect').value
    );
    try {
      const res = await api.request('/api/alerts/sos', {
        method: 'POST',
        body: targetId ? { student_id: targetId } : {}
      });
      await loadDashboardAndTracking();
      await loadAlerts();
      showToast(
        i18n.t('notifySosTriggered', { name: res.alert.student_name }),
        'error'
      );
      openNotifDrawer();
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  }

  async function updateAlertStatus(alertId, status) {
    try {
      await api.request(`/api/alerts/${alertId}/status`, {
        method: 'PATCH',
        body: { status }
      });
      await loadDashboardAndTracking();
      await loadAlerts();
      showToast(
        i18n.t('notifyAlertUpdated', { status: alertStatusLabel(status) }),
        'success'
      );
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  }

  // Bind simulation buttons across dashboard & tracking tabs
  document.querySelectorAll('.sim-start-btn').forEach((b) => b.addEventListener('click', startSimulation));
  document.querySelectorAll('.sim-stop-btn').forEach((b) => b.addEventListener('click', stopSimulation));
  document.querySelectorAll('.sim-step-btn').forEach((b) => b.addEventListener('click', stepSimulation));
  document.querySelectorAll('.sim-outside-btn').forEach((b) =>
    b.addEventListener('click', () => toggleOutsideSafeZone(null, true))
  );
  document.querySelectorAll('.sim-inside-btn').forEach((b) =>
    b.addEventListener('click', () => toggleOutsideSafeZone(null, false))
  );

  document.getElementById('quickSosHeaderBtn').addEventListener('click', () => triggerSos());
  document.getElementById('dashTriggerSosBtn').addEventListener('click', () => triggerSos());
  document.getElementById('emergencySosTriggerBtn').addEventListener('click', () => triggerSos());

  // Event delegation for alert status updates
  document.addEventListener('click', (e) => {
    const ackBtn = e.target.closest('.alert-ack-btn');
    if (ackBtn) {
      updateAlertStatus(ackBtn.getAttribute('data-id'), 'ACKNOWLEDGED');
      return;
    }
    const resolveBtn = e.target.closest('.alert-resolve-btn');
    if (resolveBtn) {
      updateAlertStatus(resolveBtn.getAttribute('data-id'), 'RESOLVED');
      return;
    }
    const stuSosBtn = e.target.closest('.stu-sos-btn');
    if (stuSosBtn) {
      triggerSos(stuSosBtn.getAttribute('data-id'));
      return;
    }
    const zoneOutBtn = e.target.closest('.zone-sim-outside-btn');
    if (zoneOutBtn) {
      toggleOutsideSafeZone(zoneOutBtn.getAttribute('data-id'), true);
      return;
    }
    const zoneInBtn = e.target.closest('.zone-sim-inside-btn');
    if (zoneInBtn) {
      toggleOutsideSafeZone(zoneInBtn.getAttribute('data-id'), false);
    }
  });

  // ==================== STUDENT CRUD & PHOTO & MANUAL LOCATION MODALS ====================
  const studentModal = document.getElementById('studentFormModal');
  const viewModal = document.getElementById('studentViewModal');
  const locationModal = document.getElementById('locationFormModal');

  function updateStudentPhotoPreview(photoData, name) {
    const img = document.getElementById('studentPhotoPreviewImg');
    const initials = document.getElementById('studentPhotoInitials');
    const removeBtn = document.getElementById('studentPhotoRemoveBtn');
    document.getElementById('studentPhotoDataInput').value = photoData || '';

    if (isSafePhotoData(photoData)) {
      img.src = photoData;
      img.classList.remove('hidden');
      initials.classList.add('hidden');
      removeBtn.classList.remove('hidden');
    } else {
      img.src = '';
      img.classList.add('hidden');
      initials.textContent = getInitials(name || 'GS');
      initials.classList.remove('hidden');
      removeBtn.classList.add('hidden');
    }
  }

  function openStudentFormModal(student = null) {
    document.getElementById('editStudentDbId').value = student ? student.id : '';
    document.getElementById('studentModalTitle').textContent = student
      ? i18n.t('editStudentModalTitle')
      : i18n.t('addStudentModalTitle');
    document.getElementById('studentNameInput').value = student ? student.student_name : '';
    document.getElementById('studentCodeInput').value = student ? student.student_code : '';
    document.getElementById('classNameInput').value = student ? student.class_name : '';
    document.getElementById('studentGenderInput').value = student ? student.gender || 'Girl' : 'Girl';
    document.getElementById('studentInstitutionInput').value = student
      ? student.institution_level || 'School'
      : 'School';
    document.getElementById('studentInstitutionNameInput').value = student ? student.institution_name || '' : '';
    document.getElementById('studentBloodGroupInput').value = student ? student.blood_group || '' : '';
    document.getElementById('studentGradeInput').value = student ? student.grade || '' : '';
    document.getElementById('studentMarksInput').value = student ? student.marks || '' : '';
    document.getElementById('studentBadgesInput').value = student ? student.badges || '' : '';
    document.getElementById('studentExtraInfoInput').value = student ? student.extra_info || '' : '';
    document.getElementById('studentHomeAddressInput').value = student ? student.home_address || '' : '';
    document.getElementById('studentKarnatakaSelect').value = '';
    document.getElementById('fatherNameInput').value = student
      ? student.father_name || student.parent_name || ''
      : '';
    document.getElementById('motherNameInput').value = student ? student.mother_name || '' : '';
    document.getElementById('parentPhoneInput').value = student ? student.phone_number : '';
    document.getElementById('motherPhoneInput').value = student ? student.mother_phone || '' : '';
    document.getElementById('parentEmailInput').value = student ? student.email || '' : '';
    document.getElementById('deviceIdInput').value = student ? student.device_id : '';
    document.getElementById('studentStatusInput').value = student ? student.status : 'ACTIVE';
    document.getElementById('studentLatInput').value =
      student && student.latest_location ? student.latest_location.latitude : '';
    document.getElementById('studentLngInput').value =
      student && student.latest_location ? student.latest_location.longitude : '';
    document.getElementById('studentLocationDetailsInput').value =
      student && student.latest_location ? student.latest_location.location_details || '' : '';
    document.getElementById('studentPhotoFileInput').value = '';
    updateStudentPhotoPreview(student ? student.photo_data : '', student ? student.student_name : 'GS');
    studentModal.classList.remove('hidden');
  }

  function closeStudentFormModal() {
    studentModal.classList.add('hidden');
  }

  document.getElementById('studentPhotoTriggerBtn').addEventListener('click', () => {
    document.getElementById('studentPhotoFileInput').click();
  });

  document.getElementById('studentPhotoRemoveBtn').addEventListener('click', () => {
    document.getElementById('studentPhotoFileInput').value = '';
    updateStudentPhotoPreview('', document.getElementById('studentNameInput').value);
  });

  document.getElementById('studentNameInput').addEventListener('input', (e) => {
    if (!document.getElementById('studentPhotoDataInput').value) {
      document.getElementById('studentPhotoInitials').textContent = getInitials(e.target.value || 'GS');
    }
  });

  document.getElementById('studentPhotoFileInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await compressPhotoToDataUrl(file);
      updateStudentPhotoPreview(dataUrl, document.getElementById('studentNameInput').value);
    } catch (err) {
      showToast(err.message || i18n.t('notifyPhotoInvalid'), 'error');
    }
  });

  document.getElementById('studentUseCenterBtn').addEventListener('click', () => {
    const lat = state.safeZone ? state.safeZone.latitude : 12.9716;
    const lng = state.safeZone ? state.safeZone.longitude : 77.5946;
    document.getElementById('studentLatInput').value = Number(lat).toFixed(6);
    document.getElementById('studentLngInput').value = Number(lng).toFixed(6);
  });

  document.getElementById('studentKarnatakaSelect').addEventListener('change', (e) => {
    const loc = KARNATAKA_LOCATIONS[Number(e.target.value)];
    if (!loc) return;
    document.getElementById('studentLatInput').value = loc.lat.toFixed(6);
    document.getElementById('studentLngInput').value = loc.lng.toFixed(6);
    document.getElementById('studentLocationDetailsInput').value = loc.locationOnly || loc.name;
    const instInput = document.getElementById('studentInstitutionNameInput');
    if (instInput && loc.schoolName) {
      instInput.value = loc.schoolName;
    }
  });

  document.getElementById('manualLocKarnatakaSelect').addEventListener('change', (e) => {
    const loc = KARNATAKA_LOCATIONS[Number(e.target.value)];
    if (!loc) return;
    document.getElementById('manualLocLatInput').value = loc.lat.toFixed(6);
    document.getElementById('manualLocLngInput').value = loc.lng.toFixed(6);
    document.getElementById('manualLocDetailsInput').value = loc.name;
  });

  document.getElementById('safeZoneKarnatakaSelect').addEventListener('change', (e) => {
    const loc = KARNATAKA_LOCATIONS[Number(e.target.value)];
    if (!loc) return;
    document.getElementById('zoneNameInput').value = loc.name;
    document.getElementById('zoneLatInput').value = loc.lat.toFixed(6);
    document.getElementById('zoneLngInput').value = loc.lng.toFixed(6);
    if (maps.safezone.map) {
      maps.safezone.map.setView([loc.lat, loc.lng], 15);
    }
  });

  document.getElementById('trackerSchoolJumpSelect')?.addEventListener('change', (e) => {
    const loc = KARNATAKA_LOCATIONS[Number(e.target.value)];
    if (!loc) return;
    if (maps.tracking.map) {
      maps.tracking.map.setView([loc.lat, loc.lng], 16);
      window.L.popup()
        .setLatLng([loc.lat, loc.lng])
        .setContent(`<strong>${esc(loc.name)}</strong><br/><a href="https://www.google.com/maps?q=${loc.lat},${loc.lng}" target="_blank" rel="noopener" class="gmap-link-pill">&#127757; ${esc(i18n.t('openGoogleMapsBtn'))} &#8599;</a>`)
        .openOn(maps.tracking.map);
    }
    const gmapBtn = document.getElementById('trackerOpenGoogleMapsLink');
    if (gmapBtn) gmapBtn.href = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`;
  });

  document.getElementById('schoolRegionFilter')?.addEventListener('change', () => {
    renderSchoolsDirectory();
  });

  document.getElementById('schoolSearchInput')?.addEventListener('input', () => {
    renderSchoolsDirectory();
  });

  document.getElementById('useDeviceLiveGpsBtn')?.addEventListener('click', () => {
    const btn = document.getElementById('useDeviceLiveGpsBtn');
    if (!navigator.geolocation) {
      showToast('Browser geolocation is not supported on this device.', 'error');
      return;
    }
    if (state.deviceGpsWatchId !== null) {
      navigator.geolocation.clearWatch(state.deviceGpsWatchId);
      state.deviceGpsWatchId = null;
      if (btn) btn.innerHTML = `&#128225; ${esc(i18n.t('useLiveDeviceGpsBtn'))}`;
      showToast('Live device GPS sharing stopped.', 'info');
      return;
    }
    const studentId = Number(document.getElementById('simStudentSelect')?.value || state.selectedStudentId);
    if (!studentId) {
      showToast('Please select a student first.', 'error');
      return;
    }
    if (btn) btn.innerHTML = `&#128721; ${esc(i18n.t('stopLiveDeviceGpsBtn'))}`;
    state.deviceGpsWatchId = navigator.geolocation.watchPosition(
      async (pos) => {
        try {
          await api.request('/api/tracking/location', {
            method: 'POST',
            body: {
              student_id: studentId,
              latitude: Number(pos.coords.latitude.toFixed(6)),
              longitude: Number(pos.coords.longitude.toFixed(6)),
              speed: pos.coords.speed ? Number((pos.coords.speed * 3.6).toFixed(1)) : 0,
              location_details: `Live Device GPS (±${Math.round(pos.coords.accuracy || 15)}m)`
            }
          });
          await loadDashboardAndTracking();
        } catch (err) {
          showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
        }
      },
      (err) => {
        showToast('Device GPS error: ' + err.message, 'error');
        if (state.deviceGpsWatchId !== null) {
          navigator.geolocation.clearWatch(state.deviceGpsWatchId);
          state.deviceGpsWatchId = null;
        }
        if (btn) btn.innerHTML = `&#128225; ${esc(i18n.t('useLiveDeviceGpsBtn'))}`;
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    showToast('Live device GPS streaming started for selected student!', 'success');
  });

  document.getElementById('openAddStudentBtn').addEventListener('click', () => openStudentFormModal(null));
  document.getElementById('closeStudentModalBtn').addEventListener('click', closeStudentFormModal);
  document.getElementById('cancelStudentModalBtn').addEventListener('click', closeStudentFormModal);

  document.getElementById('studentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editStudentDbId').value;
    const latRaw = document.getElementById('studentLatInput').value.trim();
    const lngRaw = document.getElementById('studentLngInput').value.trim();
    const payload = {
      student_name: document.getElementById('studentNameInput').value.trim(),
      student_code: document.getElementById('studentCodeInput').value.trim(),
      class_name: document.getElementById('classNameInput').value.trim(),
      gender: document.getElementById('studentGenderInput').value,
      institution_level: document.getElementById('studentInstitutionInput').value,
      institution_name: document.getElementById('studentInstitutionNameInput').value.trim(),
      blood_group: document.getElementById('studentBloodGroupInput').value.trim(),
      grade: document.getElementById('studentGradeInput').value.trim(),
      marks: document.getElementById('studentMarksInput').value.trim(),
      badges: document.getElementById('studentBadgesInput').value.trim(),
      extra_info: document.getElementById('studentExtraInfoInput').value.trim(),
      home_address: document.getElementById('studentHomeAddressInput').value.trim(),
      father_name: document.getElementById('fatherNameInput').value.trim(),
      mother_name: document.getElementById('motherNameInput').value.trim(),
      phone_number: document.getElementById('parentPhoneInput').value.trim(),
      mother_phone: document.getElementById('motherPhoneInput').value.trim(),
      email: document.getElementById('parentEmailInput').value.trim(),
      device_id: document.getElementById('deviceIdInput').value.trim(),
      photo_data: document.getElementById('studentPhotoDataInput').value || '',
      location_details: document.getElementById('studentLocationDetailsInput').value.trim(),
      status: document.getElementById('studentStatusInput').value,
      ...(latRaw !== '' || lngRaw !== '' ? { latitude: latRaw, longitude: lngRaw } : {})
    };

    try {
      if (id) {
        const res = await api.request(`/api/students/${id}`, { method: 'PUT', body: payload });
        showToast(i18n.t('notifyStudentUpdated', { name: res.student.student_name }), 'success');
      } else {
        const res = await api.request('/api/students', { method: 'POST', body: payload });
        showToast(i18n.t('notifyStudentAdded', { name: res.student.student_name }), 'success');
      }
      closeStudentFormModal();
      await Promise.all([loadStudents(), loadDashboardAndTracking()]);
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  });

  function openLocationModal(presetStudentId = null) {
    populateStudentSelectors();
    const sel = document.getElementById('locationStudentSelect');
    if (presetStudentId) {
      sel.value = String(presetStudentId);
    } else if (state.selectedStudentId) {
      sel.value = String(state.selectedStudentId);
    }

    const lat = state.pickedCoords
      ? state.pickedCoords.latitude
      : state.safeZone
      ? Number(state.safeZone.latitude).toFixed(6)
      : '12.971600';
    const lng = state.pickedCoords
      ? state.pickedCoords.longitude
      : state.safeZone
      ? Number(state.safeZone.longitude).toFixed(6)
      : '77.594600';

    document.getElementById('manualLocDetailsInput').value = '';
    document.getElementById('manualLocLatInput').value = lat;
    document.getElementById('manualLocLngInput').value = lng;
    document.getElementById('manualLocSpeedInput').value = '2.5';
    locationModal.classList.remove('hidden');
  }

  function closeLocationModal() {
    locationModal.classList.add('hidden');
  }

  document.querySelectorAll('.open-add-loc-btn').forEach((btn) => {
    btn.addEventListener('click', () => openLocationModal());
  });
  document.getElementById('closeLocationModalBtn').addEventListener('click', closeLocationModal);
  document.getElementById('cancelLocationModalBtn').addEventListener('click', closeLocationModal);
  document.getElementById('manualLocUseCenterBtn').addEventListener('click', () => {
    const lat = state.safeZone ? state.safeZone.latitude : 12.9716;
    const lng = state.safeZone ? state.safeZone.longitude : 77.5946;
    document.getElementById('manualLocLatInput').value = Number(lat).toFixed(6);
    document.getElementById('manualLocLngInput').value = Number(lng).toFixed(6);
  });

  document.getElementById('locationForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      student_id: Number(document.getElementById('locationStudentSelect').value),
      location_details: document.getElementById('manualLocDetailsInput').value.trim(),
      latitude: Number(document.getElementById('manualLocLatInput').value),
      longitude: Number(document.getElementById('manualLocLngInput').value),
      speed: Number(document.getElementById('manualLocSpeedInput').value) || 0
    };

    try {
      const res = await api.request('/api/tracking/location', { method: 'POST', body: payload });
      closeLocationModal();
      await Promise.all([loadDashboardAndTracking(), loadStudents(), loadAlerts()]);
      if (state.currentView === 'history') await loadHistory();
      if (state.currentView === 'safezone') await loadSafeZoneView();
      showToast(
        i18n.t('notifyLocationAdded', { name: res.student.student_name }),
        res.newAlert ? 'warning' : 'success'
      );
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  });

  async function openStudentProfile(id) {
    try {
      const res = await api.request(`/api/students/${id}`);
      const s = res.student;
      const latest = res.locations && res.locations[0] ? res.locations[0] : null;
      const activities = res.activities || [];
      const documents = res.documents || [];
      const body = document.getElementById('studentViewBody');

      const activitiesHtml =
        activities.length > 0
          ? activities
              .map(
                (a) =>
                  `<span class="badge badge-pink" style="margin:2px;">&#127942; ${esc(a.title)} (${esc(a.venue_name)})</span>`
              )
              .join('')
          : `<small style="color:var(--text-muted);">${esc(i18n.t('noActivitiesFound'))}</small>`;

      const docsHtml =
        documents.length > 0
          ? documents
              .map(
                (d) =>
                  `<a href="/api/documents/${d.id}/download" target="_blank" rel="noopener" class="badge badge-purple" style="margin:2px;">&#128220; ${esc(d.title)}</a>`
              )
              .join('')
          : `<small style="color:var(--text-muted);">${esc(i18n.t('noDocumentsFound'))}</small>`;

      body.innerHTML = `
        <div class="profile-header-photo">
          ${renderAvatarHtml(s, 'lg')}
          <div>
            <h3 style="color:var(--purple-900);margin-bottom:4px;">${esc(s.student_name)}</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <span class="badge badge-purple">${esc(s.student_code)}</span>
              <span class="badge badge-blue">${esc(genderLabel(s.gender))} &bull; ${esc(institutionLabel(s.institution_level))}</span>
              ${s.grade ? `<span class="badge badge-safe">${esc(i18n.t('gradeLabel'))}: ${esc(s.grade)}</span>` : ''}
              ${s.blood_group ? `<span class="badge badge-pink">${esc(s.blood_group)}</span>` : ''}
            </div>
            ${s.institution_name ? `<div style="font-size:0.84rem;color:var(--text-muted);margin-top:4px;font-weight:600;">&#127979; ${esc(s.institution_name)}</div>` : ''}
          </div>
        </div>
        <div class="profile-grid">
          <div class="profile-field"><small>${esc(i18n.t('studentNameLabel'))}</small><strong>${esc(s.student_name)}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('studentIdLabel'))}</small><strong>${esc(s.student_code)}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('institutionNameLabel'))}</small><strong>${esc(s.institution_name || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('classLabel'))}</small><strong>${esc(s.class_name)}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('gradeLabel'))}</small><strong>${esc(s.grade || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('marksLabel'))}</small><strong>${esc(s.marks || '--')}</strong></div>
          <div class="profile-field" style="grid-column:1 / -1;"><small>${esc(i18n.t('badgesLabel'))}</small><div>${s.badges ? renderBadgesHtml(s.badges) : '--'}</div></div>
          <div class="profile-field" style="grid-column:1 / -1;"><small>${esc(i18n.t('extraInfoLabel'))}</small><strong>${esc(s.extra_info || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('fatherNameLabel'))}</small><strong>${esc(s.father_name || s.parent_name || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('motherNameLabel'))}</small><strong>${esc(s.mother_name || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('parentPhoneLabel'))}</small><strong>${esc(s.phone_number)}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('motherPhoneLabel'))}</small><strong>${esc(s.mother_phone || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('parentEmailLabel'))}</small><strong>${esc(s.email || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('bloodGroupLabel'))}</small><strong>${esc(s.blood_group || '--')}</strong></div>
          <div class="profile-field" style="grid-column:1 / -1;"><small>${esc(i18n.t('homeAddressLabel'))}</small><strong>${esc(s.home_address || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('deviceIdLabel'))}</small><strong>${esc(s.device_id || '--')}</strong></div>
          <div class="profile-field"><small>${esc(i18n.t('colZoneStatus'))}</small>${latest ? zoneBadgeHtml(latest.inside_safe_zone === 1) : '--'}</div>
        </div>
        <div style="margin-bottom: 12px;">
          <strong style="display:block;margin-bottom:6px;">${esc(i18n.t('latestCoordinatesLabel'))}</strong>
          ${
            latest
              ? `<div class="badge badge-blue">${esc(latest.location_details || '')} &bull; ${Number(latest.latitude).toFixed(6)}, ${Number(latest.longitude).toFixed(6)} (${esc(latest.recorded_at)})</div>`
              : '<span>--</span>'
          }
        </div>
        <div style="margin-bottom: 12px;">
          <strong style="display:block;margin-bottom:6px;">${esc(i18n.t('studentActivitiesLabel'))}</strong>
          <div>${activitiesHtml}</div>
        </div>
        <div style="margin-bottom: 14px;">
          <strong style="display:block;margin-bottom:6px;">${esc(i18n.t('navDocuments'))}</strong>
          <div>${docsHtml}</div>
        </div>
        <div id="studentQrBox" class="photo-upload-row" style="margin-bottom:14px;">
          <div style="color:var(--text-muted);font-size:0.84rem;">Loading QR...</div>
        </div>
        <div class="action-group">
          <button type="button" class="btn btn-primary btn-sm profile-add-loc-btn" data-id="${s.id}">
            + ${esc(i18n.t('addLocationBtn'))}
          </button>
          <button type="button" class="btn btn-sos btn-sm stu-sos-btn" data-id="${s.id}">
            &#128680; ${esc(i18n.t('triggerStudentSosBtn'))}
          </button>
        </div>
      `;
      const addLocBtn = body.querySelector('.profile-add-loc-btn');
      if (addLocBtn) {
        addLocBtn.addEventListener('click', () => {
          viewModal.classList.add('hidden');
          openLocationModal(s.id);
        });
      }
      viewModal.classList.remove('hidden');

      api.request(`/api/public/qr/${s.id}`).then((qrRes) => {
        const qrBox = document.getElementById('studentQrBox');
        if (!qrBox) return;
        const permUrl = qrRes.permanentUrl || qrRes.scanUrl;
        qrBox.innerHTML = `
          <img src="${esc(qrRes.qrDataUrl)}" alt="Parent QR Code" style="width:104px;height:104px;border-radius:10px;border:1px solid var(--purple-200);" />
          <div class="photo-upload-controls" style="flex:1;min-width:200px;">
            <strong style="font-size:0.88rem;color:var(--purple-900);">${esc(i18n.t('permanentLinkLabel'))}</strong>
            <small style="color:var(--text-muted);font-size:0.78rem;">${esc(i18n.t('qrScanHint'))}</small>
            <input type="text" class="perm-link-url" value="${esc(permUrl)}" readonly />
            <div class="photo-upload-actions">
              <a href="${esc(permUrl)}" target="_blank" rel="noopener" class="btn btn-blue btn-sm">${esc(i18n.t('openPermLinkBtn'))}</a>
              <button type="button" id="copyQrLinkBtn" class="btn btn-outline btn-sm">${esc(i18n.t('copyPermLinkBtn'))}</button>
            </div>
          </div>
        `;
        const copyBtn = document.getElementById('copyQrLinkBtn');
        if (copyBtn) {
          copyBtn.addEventListener('click', () => {
            copyText(permUrl).then(() => {
              showToast(i18n.t('notifyScanLinkCopied'), 'success');
            });
          });
        }
      }).catch(() => {});
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  }

  document.getElementById('closeViewModalBtn').addEventListener('click', () => viewModal.classList.add('hidden'));
  document.getElementById('closeViewModalFooterBtn').addEventListener('click', () => viewModal.classList.add('hidden'));

  document.getElementById('studentsTableBody').addEventListener('click', async (e) => {
    const photoBtn = e.target.closest('.stu-photo-btn');
    if (photoBtn) {
      pendingPhotoStudentId = Number(photoBtn.getAttribute('data-id'));
      const quickInput = document.getElementById('quickChildPhotoInput');
      if (quickInput) {
        quickInput.value = '';
        quickInput.click();
      }
      return;
    }

    const viewBtn = e.target.closest('.stu-view-btn');
    if (viewBtn) {
      openStudentProfile(viewBtn.getAttribute('data-id'));
      return;
    }

    const editBtn = e.target.closest('.stu-edit-btn');
    if (editBtn) {
      const id = Number(editBtn.getAttribute('data-id'));
      const found = state.students.find((s) => s.id === id);
      if (found) openStudentFormModal(found);
      return;
    }

    const locateBtn = e.target.closest('.stu-locate-btn');
    if (locateBtn) {
      const id = Number(locateBtn.getAttribute('data-id'));
      state.selectedStudentId = id;
      document.getElementById('simStudentSelect').value = String(id);
      switchView('tracking');
      const tracked = state.trackedStudents.find((s) => s.id === id);
      if (tracked && tracked.location && maps.tracking.map) {
        maps.tracking.map.setView([tracked.location.latitude, tracked.location.longitude], 16);
        const marker = maps.tracking.markers.get(id);
        if (marker) marker.openPopup();
      }
      return;
    }

    const linkBtn = e.target.closest('.stu-link-btn');
    if (linkBtn) {
      const url = linkBtn.getAttribute('data-url');
      if (url) {
        copyText(url).then(() => {
          showToast(i18n.t('notifyScanLinkCopied'), 'success');
        });
      }
      return;
    }

    const delBtn = e.target.closest('.stu-del-btn');
    if (delBtn) {
      const id = Number(delBtn.getAttribute('data-id'));
      if (!window.confirm(i18n.t('confirmDeleteMsg'))) return;
      try {
        const res = await api.request(`/api/students/${id}`, { method: 'DELETE' });
        showToast(i18n.t('notifyStudentDeleted', { name: res.deletedName }), 'info');
        await Promise.all([loadStudents(), loadDashboardAndTracking()]);
      } catch (err) {
        showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
      }
    }
  });

  document.getElementById('childrenPhotoGrid')?.addEventListener('click', (e) => {
    const photoBtn = e.target.closest('.stu-photo-btn');
    if (!photoBtn) return;
    pendingPhotoStudentId = Number(photoBtn.getAttribute('data-id'));
    const quickInput = document.getElementById('quickChildPhotoInput');
    if (quickInput) {
      quickInput.value = '';
      quickInput.click();
    }
  });

  document.getElementById('quickChildPhotoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !pendingPhotoStudentId) return;
    try {
      const dataUrl = await compressPhotoToDataUrl(file);
      const res = await api.request(`/api/students/${pendingPhotoStudentId}/photo`, {
        method: 'PATCH',
        body: { photo_data: dataUrl }
      });
      showToast(i18n.t('notifyPhotoUpdated', { name: res.student.student_name }), 'success');
      await Promise.all([loadStudents(), loadDashboardAndTracking()]);
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    } finally {
      pendingPhotoStudentId = null;
    }
  });

  // ==================== EXTRA-CURRICULAR ACTIVITIES MODAL & HANDLERS ====================
  const activityModal = document.getElementById('activityFormModal');

  function openActivityModal(activity = null) {
    populateStudentSelectors();
    document.getElementById('editActivityId').value = activity ? activity.id : '';
    document.getElementById('activityModalTitle').textContent = activity
      ? i18n.t('editActivityModalTitle')
      : i18n.t('addActivityModalTitle');

    const stuSel = document.getElementById('activityStudentSelect');
    if (activity) {
      stuSel.value = String(activity.student_id);
    } else if (state.selectedStudentId) {
      stuSel.value = String(state.selectedStudentId);
    }

    document.getElementById('activityTitleInput').value = activity ? activity.title : '';
    document.getElementById('activityCategoryInput').value = activity ? activity.category : 'SPORTS';
    document.getElementById('activityVenueInput').value = activity ? activity.venue_name : '';
    document.getElementById('activityLatInput').value =
      activity && activity.latitude !== null && activity.latitude !== undefined
        ? activity.latitude
        : state.safeZone
        ? Number(state.safeZone.latitude).toFixed(6)
        : '12.971600';
    document.getElementById('activityLngInput').value =
      activity && activity.longitude !== null && activity.longitude !== undefined
        ? activity.longitude
        : state.safeZone
        ? Number(state.safeZone.longitude).toFixed(6)
        : '77.594600';
    document.getElementById('activityDateInput').value = activity
      ? activity.activity_date
      : new Date().toISOString().slice(0, 10);
    document.getElementById('activityTimeInput').value = activity ? activity.activity_time || '' : '16:00';
    document.getElementById('activityPointsInput').value = activity ? activity.points : 25;
    document.getElementById('activityStatusInput').value = activity ? activity.status : 'UPCOMING';
    document.getElementById('activityAchievementInput').value = activity ? activity.achievement || '' : '';
    activityModal.classList.remove('hidden');
  }

  function closeActivityModal() {
    activityModal.classList.add('hidden');
  }

  document.getElementById('openAddActivityBtn').addEventListener('click', () => openActivityModal(null));
  document.getElementById('closeActivityModalBtn').addEventListener('click', closeActivityModal);
  document.getElementById('cancelActivityModalBtn').addEventListener('click', closeActivityModal);

  document.getElementById('activityCategoryPills').addEventListener('click', (e) => {
    const pill = e.target.closest('.cat-pill');
    if (!pill) return;
    state.activityCategoryFilter = pill.getAttribute('data-category') || '';
    document.querySelectorAll('#activityCategoryPills .cat-pill').forEach((p) => {
      p.classList.toggle('active', p === pill);
    });
    loadActivities();
  });

  document.getElementById('activityForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editActivityId').value;
    const latRaw = document.getElementById('activityLatInput').value.trim();
    const lngRaw = document.getElementById('activityLngInput').value.trim();
    const payload = {
      student_id: Number(document.getElementById('activityStudentSelect').value),
      title: document.getElementById('activityTitleInput').value.trim(),
      category: document.getElementById('activityCategoryInput').value,
      venue_name: document.getElementById('activityVenueInput').value.trim(),
      activity_date: document.getElementById('activityDateInput').value,
      activity_time: document.getElementById('activityTimeInput').value.trim(),
      points: Number(document.getElementById('activityPointsInput').value) || 0,
      status: document.getElementById('activityStatusInput').value,
      achievement: document.getElementById('activityAchievementInput').value.trim(),
      ...(latRaw !== '' || lngRaw !== '' ? { latitude: latRaw, longitude: lngRaw } : {})
    };

    try {
      if (id) {
        const res = await api.request(`/api/activities/${id}`, { method: 'PUT', body: payload });
        showToast(i18n.t('notifyActivityUpdated', { title: res.activity.title }), 'success');
      } else {
        const res = await api.request('/api/activities', { method: 'POST', body: payload });
        showToast(i18n.t('notifyActivityAdded', { title: res.activity.title }), 'success');
      }
      closeActivityModal();
      await loadActivities();
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  });

  document.addEventListener('click', async (e) => {
    const mapBtn = e.target.closest('.act-map-btn');
    if (mapBtn) {
      const lat = Number(mapBtn.getAttribute('data-lat'));
      const lng = Number(mapBtn.getAttribute('data-lng'));
      const title = mapBtn.getAttribute('data-title') || '';
      switchView('tracking');
      setTimeout(() => {
        if (maps.tracking.map && Number.isFinite(lat) && Number.isFinite(lng)) {
          maps.tracking.map.setView([lat, lng], 17);
          window.L.popup()
            .setLatLng([lat, lng])
            .setContent(`<strong>&#127942; ${esc(title)}</strong><br/><small>${lat.toFixed(6)}, ${lng.toFixed(6)}</small>`)
            .openOn(maps.tracking.map);
        }
      }, 120);
      return;
    }

    const statusBtn = e.target.closest('.act-status-btn');
    if (statusBtn) {
      const id = statusBtn.getAttribute('data-id');
      const status = statusBtn.getAttribute('data-status');
      try {
        const res = await api.request(`/api/activities/${id}/status`, {
          method: 'PATCH',
          body: { status }
        });
        showToast(i18n.t('notifyActivityUpdated', { title: res.activity.title }), 'success');
        await loadActivities();
      } catch (err) {
        showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
      }
      return;
    }

    const editBtn = e.target.closest('.act-edit-btn');
    if (editBtn) {
      const id = Number(editBtn.getAttribute('data-id'));
      const found = state.activities.find((a) => a.id === id);
      if (found) openActivityModal(found);
      return;
    }

    const delBtn = e.target.closest('.act-del-btn');
    if (delBtn) {
      const id = Number(delBtn.getAttribute('data-id'));
      if (!window.confirm(i18n.t('confirmDeleteActivityMsg'))) return;
      try {
        const res = await api.request(`/api/activities/${id}`, { method: 'DELETE' });
        showToast(i18n.t('notifyActivityDeleted', { title: res.deletedTitle }), 'info');
        await loadActivities();
      } catch (err) {
        showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
      }
    }
  });

  // Filters
  document.getElementById('studentSearchInput').addEventListener('input', () => loadStudents());
  document.getElementById('studentStatusFilter').addEventListener('change', () => loadStudents());
  document.getElementById('simStudentSelect').addEventListener('change', (e) => {
    state.selectedStudentId = Number(e.target.value) || null;
    renderGpsTrackerTelemetryCard();
  });
  document.getElementById('alertStatusFilter').addEventListener('change', () => loadAlerts());
  document.getElementById('refreshHistoryBtn').addEventListener('click', () => loadHistory());
  document.getElementById('historyStudentFilter').addEventListener('change', () => loadHistory());
  document.getElementById('historyDateFilter').addEventListener('change', () => loadHistory());

  // Certificates & Documents Modal & Handlers
  const docModal = document.getElementById('documentFormModal');
  function openDocModal() {
    populateStudentSelectors();
    document.getElementById('documentForm').reset();
    if (state.selectedStudentId) {
      document.getElementById('docStudentSelect').value = String(state.selectedStudentId);
    }
    document.getElementById('docIssuedDateInput').value = new Date().toISOString().slice(0, 10);
    docModal.classList.remove('hidden');
  }
  function closeDocModal() {
    docModal.classList.add('hidden');
  }
  document.getElementById('openAddDocBtn')?.addEventListener('click', openDocModal);
  document.getElementById('closeDocModalBtn')?.addEventListener('click', closeDocModal);
  document.getElementById('cancelDocModalBtn')?.addEventListener('click', closeDocModal);
  document.getElementById('docStudentFilter')?.addEventListener('change', () => loadDocuments());
  document.getElementById('docTypeFilter')?.addEventListener('change', () => loadDocuments());

  document.getElementById('documentForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fileInput = document.getElementById('docFileInput');
    const file = fileInput.files && fileInput.files[0];
    const basePayload = {
      student_id: Number(document.getElementById('docStudentSelect').value),
      title: document.getElementById('docTitleInput').value.trim(),
      doc_type: document.getElementById('docTypeInput').value,
      issued_by: document.getElementById('docIssuedByInput').value.trim(),
      issued_date: document.getElementById('docIssuedDateInput').value,
      notes: document.getElementById('docNotesInput')?.value.trim() || ''
    };

    const submitPayload = async (payload) => {
      try {
        const res = await api.request('/api/documents', { method: 'POST', body: payload });
        closeDocModal();
        showToast(i18n.t('notifyDocAdded', { title: res.document.title }), 'success');
        await loadDocuments();
      } catch (err) {
        showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
      }
    };

    if (!file) {
      await submitPayload({
        ...basePayload,
        file_name: `${basePayload.title.slice(0, 40) || 'certificate'}.txt`,
        file_data: ''
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      await submitPayload({
        ...basePayload,
        file_name: file.name,
        file_data: reader.result
      });
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('documentsTableBody')?.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('.doc-del-btn');
    if (!delBtn) return;
    const id = delBtn.getAttribute('data-id');
    if (!window.confirm(i18n.t('confirmDeleteDocMsg'))) return;
    try {
      const res = await api.request(`/api/documents/${id}`, { method: 'DELETE' });
      showToast(i18n.t('notifyDocDeleted', { title: res.deletedTitle }), 'info');
      await loadDocuments();
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  });

  // Safe Zone Save
  document.getElementById('safeZoneForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('safeZoneIdInput').value || 1;
    const payload = {
      zone_name: document.getElementById('zoneNameInput').value.trim(),
      latitude: Number(document.getElementById('zoneLatInput').value),
      longitude: Number(document.getElementById('zoneLngInput').value),
      radius_meters: Number(document.getElementById('zoneRadiusInput').value),
      is_active: document.getElementById('zoneActiveInput').checked
    };

    try {
      await api.request(`/api/safe-zones/${id}`, { method: 'PUT', body: payload });
      await Promise.all([loadSafeZoneView(), loadDashboardAndTracking()]);
      showToast(i18n.t('notifySafeZoneSaved'), 'success');
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  });

  // Change Admin Username & Password
  document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const new_username = document.getElementById('newUsernameInput')?.value.trim() || '';
    const full_name = document.getElementById('adminFullNameInput')?.value.trim() || '';
    const current_password = document.getElementById('currentPasswordInput').value;
    const new_password = document.getElementById('newPasswordInput').value;

    try {
      const res = await api.request('/api/auth/change-credentials', {
        method: 'POST',
        body: { new_username, full_name, current_password, new_password }
      });
      state.admin = res.admin;
      document.getElementById('adminNameDisplay').textContent = res.admin.username;
      document.getElementById('changePasswordForm').reset();
      showToast(i18n.t('notifyCredentialsUpdated'), 'success');
    } catch (err) {
      showToast(i18n.t('notifyErrorPrefix') + err.message, 'error');
    }
  });

  // Logout
  document.getElementById('logoutBtn').addEventListener('click', async () => {
    try {
      await api.request('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } finally {
      window.location.href = '/login.html';
    }
  });

  // ==================== BOOTSTRAP ====================
  async function init() {
    try {
      const me = await api.request('/api/auth/me');
      state.admin = me.admin;
      state.loginLogs = me.recentLogins || [];
      state.lastLoginAt = me.lastLoginAt || '';
      document.getElementById('adminNameDisplay').textContent = me.admin.username;
      renderSchoolsDirectory();
      renderLoginLogs();

      await Promise.all([loadStudents(), loadDashboardAndTracking(), loadAlerts(), loadActivities()]);
      ensureMap('dashboard', 'dashboardMap');
      renderAllMaps();

      // Poll live updates every 3 seconds so simulation moves markers smoothly
      state.pollTimer = setInterval(async () => {
        try {
          await loadDashboardAndTracking();
          if (state.currentView === 'history') await loadHistory();
          if (state.currentView === 'emergency') await loadAlerts();
          if (state.currentView === 'safezone') await loadSafeZoneView();
        } catch {
          // Handled inside api.request
        }
      }, 3000);
    } catch (err) {
      console.error('Initialization failed:', err);
    }
  }

  init();
});
