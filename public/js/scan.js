document.addEventListener('DOMContentLoaded', () => {
  const i18n = window.GirlSafeI18n;
  const api = window.GirlSafeApi;
  const esc = api.escapeHtml;

  i18n.setLang(i18n.getLang());
  let scanData = null;
  let map = null;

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

  function renderScanView() {
    if (!scanData) return;
    const s = scanData.student;
    const loc = scanData.latestLocation;
    const z = scanData.safeZone;
    const alerts = scanData.activeAlerts || [];
    const inside = loc ? loc.inside_safe_zone === 1 : true;

    const emergencyBanner = document.getElementById('scanEmergencyAlertBanner');
    if (emergencyBanner) {
      if (alerts.length > 0 || !inside) {
        const topAlert = alerts[0];
        const msg = topAlert
          ? `${topAlert.alert_type === 'SOS_EMERGENCY' ? 'SOS EMERGENCY ACTIVE' : 'SAFE ZONE ALERT'} • ${topAlert.created_at}`
          : i18n.t('outsideWarningBanner');
        emergencyBanner.innerHTML = `
          <span>&#128680; ${esc(msg)}</span>
          <a href="tel:112" class="btn btn-sos btn-sm">Call 112</a>
        `;
        emergencyBanner.classList.remove('hidden');
      } else {
        emergencyBanner.classList.add('hidden');
      }
    }

    const avatarHtml =
      s.photo_data && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(s.photo_data)
        ? `<img class="student-avatar-lg" src="${esc(s.photo_data)}" alt="${esc(s.student_name)}" />`
        : `<div class="student-avatar-lg">${esc((s.student_name || 'GS').slice(0, 2).toUpperCase())}</div>`;

    document.getElementById('scanStudentHeader').innerHTML = `
      ${avatarHtml}
      <div>
        <h2 style="color:var(--purple-900);margin-bottom:4px;">${esc(s.student_name)}</h2>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <span class="badge badge-purple">${esc(s.student_code)}</span>
          <span class="badge badge-blue">${esc(s.class_name)}</span>
          ${s.grade ? `<span class="badge badge-safe">${esc(i18n.t('gradeLabel'))}: ${esc(s.grade)}</span>` : ''}
          ${s.blood_group ? `<span class="badge badge-pink">${esc(s.blood_group)}</span>` : ''}
        </div>
        ${s.institution_name ? `<div style="font-size:0.86rem;color:var(--text-muted);margin-top:4px;font-weight:600;">&#127979; ${esc(s.institution_name)}</div>` : ''}
      </div>
    `;

    document.getElementById('scanZoneBadge').innerHTML = inside
      ? `<span class="badge badge-safe">${esc(i18n.t('insideSafeZone'))}</span>`
      : `<span class="badge badge-warning">${esc(i18n.t('outsideSafeZone'))}</span>`;

    const badgesHtml = s.badges
      ? s.badges
          .split(',')
          .map((b) => b.trim())
          .filter(Boolean)
          .map((b) => `<span class="badge badge-pink" style="margin:2px;">&#127941; ${esc(b)}</span>`)
          .join('')
      : '--';

    document.getElementById('scanDetailsGrid').innerHTML = `
      <div class="profile-field"><small>${esc(i18n.t('gradeLabel'))}</small><strong>${esc(s.grade || '--')}</strong></div>
      <div class="profile-field"><small>${esc(i18n.t('marksLabel'))}</small><strong>${esc(s.marks || '--')}</strong></div>
      <div class="profile-field" style="grid-column:1 / -1;"><small>${esc(i18n.t('badgesLabel'))}</small><div>${badgesHtml}</div></div>
      <div class="profile-field" style="grid-column:1 / -1;"><small>${esc(i18n.t('extraInfoLabel'))}</small><strong>${esc(s.extra_info || '--')}</strong></div>
      <div class="profile-field"><small>${esc(i18n.t('fatherNameLabel'))}</small><strong>${esc(s.father_name || s.parent_name || '--')}</strong></div>
      <div class="profile-field"><small>${esc(i18n.t('motherNameLabel'))}</small><strong>${esc(s.mother_name || '--')}</strong></div>
      <div class="profile-field"><small>${esc(i18n.t('parentPhoneLabel'))}</small><strong>${s.phone_number ? `<a href="tel:${esc(s.phone_number)}">${esc(s.phone_number)}</a>` : '--'}</strong></div>
      <div class="profile-field"><small>${esc(i18n.t('motherPhoneLabel'))}</small><strong>${s.mother_phone ? `<a href="tel:${esc(s.mother_phone)}">${esc(s.mother_phone)}</a>` : '--'}</strong></div>
      <div class="profile-field" style="grid-column:1 / -1;"><small>${esc(i18n.t('colLocationDetails'))}</small><strong>${esc(loc && loc.location_details ? loc.location_details : '--')}</strong></div>
      <div class="profile-field"><small>${esc(i18n.t('colAlertCoords'))}</small><strong>${loc ? `${Number(loc.latitude).toFixed(6)}, ${Number(loc.longitude).toFixed(6)}` : '--'}</strong></div>
      <div class="profile-field"><small>${esc(i18n.t('colTime'))}</small><strong>${loc ? esc(loc.recorded_at) : '--'}</strong></div>
    `;

    const permInput = document.getElementById('scanPermLinkInput');
    if (permInput) {
      const token = s.scan_token || new URLSearchParams(window.location.search).get('token') || '';
      permInput.value = `${window.location.origin}/p/${encodeURIComponent(token)}`;
    }

    const coordsEl = document.getElementById('scanDetailsGrid');
    if (coordsEl && loc) {
      const lat = Number(loc.latitude);
      const lng = Number(loc.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const gmapDiv = document.createElement('div');
        gmapDiv.className = 'profile-field';
        gmapDiv.style.gridColumn = '1 / -1';
        gmapDiv.innerHTML = `<a href="https://www.google.com/maps?q=${lat},${lng}" target="_blank" rel="noopener" class="btn btn-blue btn-sm">&#127757; Open Live Location in Google Maps &#8599;</a>`;
        coordsEl.appendChild(gmapDiv);
      }
    }

    const acts = scanData.activities || [];
    document.getElementById('scanActivitiesList').innerHTML =
      acts.length === 0
        ? `<small style="color:var(--text-muted);">--</small>`
        : acts
            .map(
              (a) => `<div style="margin-bottom:8px;"><strong>&#127942; ${esc(a.title)}</strong><br/><small style="color:var(--text-muted);">${esc(a.venue_name)} &bull; ${esc(a.activity_date)}</small></div>`
            )
            .join('');

    const certs = scanData.certificates || [];
    document.getElementById('scanCertificatesList').innerHTML =
      certs.length === 0
        ? `<small style="color:var(--text-muted);">--</small>`
        : certs
            .map(
              (c) => `<div style="margin-bottom:8px;"><strong>&#128220; ${esc(c.title)}</strong><br/><small style="color:var(--text-muted);">${esc(c.issued_by || '')} &bull; ${esc(c.issued_date || '')}</small></div>`
            )
            .join('');

    if (typeof window.L !== 'undefined' && loc) {
      const lat = Number(loc.latitude);
      const lng = Number(loc.longitude);
      if (!map && Number.isFinite(lat) && Number.isFinite(lng)) {
        map = window.L.map('scanMap').setView([lat, lng], 15);
        const googleStreets = window.L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
          maxZoom: 20,
          attribution: '&copy; Google Maps'
        });
        const googleHybrid = window.L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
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
          'Google Satellite': googleHybrid,
          OpenStreetMap: osm
        }).addTo(map);

        if (z) {
          window.L.circle([Number(z.latitude), Number(z.longitude)], {
            color: '#6d28d9',
            fillColor: '#38bdf8',
            fillOpacity: 0.14,
            radius: z.radius_meters
          }).addTo(map);
        }

        window.L.marker([lat, lng])
          .addTo(map)
          .bindPopup(`<strong>${esc(s.student_name)}</strong><br/>${esc(loc.location_details || '')}`)
          .openPopup();
      }
      if (map) {
        setTimeout(() => map.invalidateSize(), 80);
      }
    }
  }

  document.getElementById('scanLangToggle').addEventListener('click', () => {
    i18n.toggleLang();
    renderScanView();
  });

  const copyPermBtn = document.getElementById('scanCopyPermLinkBtn');
  if (copyPermBtn) {
    copyPermBtn.addEventListener('click', () => {
      const permInput = document.getElementById('scanPermLinkInput');
      if (!permInput || !permInput.value) return;
      copyText(permInput.value).then(() => {
        const orig = copyPermBtn.textContent;
        copyPermBtn.textContent = i18n.t('notifyScanLinkCopied');
        setTimeout(() => {
          copyPermBtn.textContent = orig;
        }, 2000);
      });
    });
  }

  async function loadScan() {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token') || '';
    if (!token) {
      document.getElementById('scanLoading').classList.add('hidden');
      const errEl = document.getElementById('scanError');
      errEl.textContent = 'Missing QR scan token.';
      errEl.classList.remove('hidden');
      return;
    }

    try {
      const res = await api.request(`/api/public/scan/${encodeURIComponent(token)}`, {
        skipAuthRedirect: true
      });
      scanData = res;
      document.getElementById('scanLoading').classList.add('hidden');
      document.getElementById('scanContent').classList.remove('hidden');
      renderScanView();
    } catch (err) {
      document.getElementById('scanLoading').classList.add('hidden');
      const errEl = document.getElementById('scanError');
      errEl.textContent = err.message || 'Unable to load student QR location.';
      errEl.classList.remove('hidden');
    }
  }

  loadScan();
});
