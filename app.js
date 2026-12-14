// ============================================================================
// CONFIGURATIE: VUL HIER JOUW SUPABASE GEGEVENS IN
// (Te vinden in Supabase onder: Project Settings > API)
// ============================================================================
const SUPABASE_URL = 'https://uthigekzbixmrmzlaupp.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InV0aGlnZWt6Yml4bXJtemxhdXBwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxNTUzNjUsImV4cCI6MjExMjczMTM2NX0.n29609fZq6mzK17oJxL4lp_Hc41vZbr7vz0J3P_ZV2I';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Globale status
let currentUser = null;
let currentProfile = null;
let allClasses = [];
let allStudents = [];
let allOptions = [];
let allIncidents = [];
let allEscalations = [];

// ============================================================================
// AUTHENTICATIE & INITIALISATIE
// ============================================================================
window.addEventListener('DOMContentLoaded', async () => {
  const { data: { session } } = await db.auth.getSession();
  if (session) {
    await initApp(session.user);
  }
});

function switchAuthTab(tab) {
  document.getElementById('tab-login').classList.toggle('active', tab === 'login');
  document.getElementById('tab-register').classList.toggle('active', tab === 'register');
  document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
  document.getElementById('register-form').classList.toggle('hidden', tab !== 'register');
  document.getElementById('auth-message').classList.add('hidden');
}

function showAuthMsg(msg, isSuccess = false) {
  const el = document.getElementById('auth-message');
  el.textContent = msg;
  el.classList.toggle('success', isSuccess);
  el.classList.remove('hidden');
}

async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error) return showAuthMsg('Inloggen mislukt: ' + error.message);
  await initApp(data.user);
}

async function handleRegister(e) {
  e.preventDefault();
  const full_name = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  const { error } = await db.auth.signUp({
    email,
    password,
    options: { data: { full_name } }
  });
  if (error) return showAuthMsg('Registratie mislukt: ' + error.message);
  showAuthMsg('Account aangemaakt! Je kunt nu inloggen.', true);
  switchAuthTab('login');
}

async function handleLogout() {
  await db.auth.signOut();
  location.reload();
}

async function initApp(user) {
  currentUser = user;
  const { data: profile, error } = await db
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error || !profile) {
    alert('Profiel kon niet geladen worden. Controleer of supabase_setup.sql is uitgevoerd.');
    return;
  }
  currentProfile = profile;

  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');
  document.getElementById('user-name-display').textContent = profile.full_name;
  document.getElementById('user-role-display').textContent = profile.role;

  // Rechten toepassen op UI
  const isOpvolger = ['opvolger', 'beheerder'].includes(profile.role);
  const isAdmin = profile.role === 'beheerder';

  document.querySelectorAll('.opvolger-only').forEach(el => el.classList.toggle('hidden', !isOpvolger));
  document.querySelectorAll('.admin-only').forEach(el => el.classList.toggle('hidden', !isAdmin));

  await loadReferenceData();
  await loadAllData();
}

// ============================================================================
// REFERENTIEDATA & MELDINGEN LADEN
// ============================================================================
async function loadReferenceData() {
  const [clsRes, stdRes, optRes] = await Promise.all([
    db.from('classes').select('*').order('code'),
    db.from('students').select('*').eq('active', true).order('full_name'),
    db.from('dropdown_options').select('*').eq('active', true).order('sort_order')
  ]);

  allClasses = clsRes.data || [];
  allStudents = stdRes.data || [];
  allOptions = optRes.data || [];

  // Klassen-dropdowns vullen
  ['new-class', 'fiche-class', 'new-student-class'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = '<option value="">-- Kies klas --</option>' +
      allClasses.map(c => `<option value="${c.id}" data-code="${c.code}">${c.code}</option>`).join('');
  });

  // Redenen vullen
  const reasons = allOptions.filter(o => o.category === 'reden_nablijven');
  document.getElementById('new-reason').innerHTML =
    '<option value="">-- Geen / n.v.t. --</option>' +
    reasons.map(r => `<option value="${r.label}">${r.label}</option>`).join('');

  // Opvolgers vullen
  const coaches = allOptions.filter(o => o.category === 'opvolger');
  const coachHtml = '<option value="">-- Niet toegewezen --</option>' +
    coaches.map(c => `<option value="${c.label}">${c.label}</option>`).join('');
  document.getElementById('new-coach').innerHTML = coachHtml;
  document.getElementById('edit-coach').innerHTML = coachHtml;
  document.getElementById('filter-coach').innerHTML =
    '<option value="">Alle opvolgers</option>' +
    coaches.map(c => `<option value="${c.label}">${c.label}</option>`).join('');
}

function populateStudentDropdown(classSelectId, studentSelectId) {
  const classId = parseInt(document.getElementById(classSelectId).value);
  const studentSel = document.getElementById(studentSelectId);
  const filtered = allStudents.filter(s => s.class_id === classId);
  studentSel.innerHTML = '<option value="">-- Kies leerling --</option>' +
    filtered.map(s => `<option value="${s.id}">${s.full_name}</option>`).join('');
}

async function loadAllData() {
  const { data: incidents } = await db
    .from('incidents')
    .select('*, students(full_name)')
    .order('incident_date', { ascending: false })
    .order('id', { ascending: false });

  allIncidents = incidents || [];
  renderIncidents();
  renderArchive();

  if (['opvolger', 'beheerder'].includes(currentProfile.role)) {
    const { data: esc } = await db
      .from('escalation_alerts')
      .select('*')
      .order('total_count', { ascending: false });
    allEscalations = esc || [];
    renderEscalations();
  }

  if (currentProfile.role === 'beheerder') {
    await loadUsersForAdmin();
  }
}

// ============================================================================
// WEERGAVE & FILTERS
// ============================================================================
function switchView(view) {
  document.querySelectorAll('.view-section').forEach(s => s.classList.add('hidden'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById(`view-${view}`).classList.remove('hidden');
  document.querySelector(`.nav-btn[data-view="${view}"]`).classList.add('active');
}

function getStatusPill(status) {
  const map = {
    'Open': 'pill-open',
    'In opvolging': 'pill-progress',
    'Herplannen / Herkansing': 'pill-reschedule',
    'Afgehandeld': 'pill-done'
  };
  return `<span class="pill ${map[status] || ''}">${status}</span>`;
}

function renderIncidents() {
  const typeF = document.getElementById('filter-type').value;
  const coachF = document.getElementById('filter-coach').value;
  const statusF = document.getElementById('filter-status').value;
  const searchF = document.getElementById('filter-search').value.toLowerCase();
  const isOpvolger = ['opvolger', 'beheerder'].includes(currentProfile.role);

  const openList = allIncidents.filter(i => {
    if (i.status === 'Afgehandeld') return false;
    if (statusF !== 'active' && i.status !== statusF) return false;
    if (typeF && i.sanction_type !== typeF) return false;
    if (coachF && i.assigned_coach !== coachF) return false;
    const sName = (i.students?.full_name || '').toLowerCase();
    const cls = (i.class_snapshot || '').toLowerCase();
    if (searchF && !sName.includes(searchF) && !cls.includes(searchF)) return false;
    return true;
  });

  document.getElementById('badge-open').textContent = allIncidents.filter(i => i.status !== 'Afgehandeld').length;

  const tbody = document.getElementById('tbody-open');
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  tbody.innerHTML = openList.map(i => {
    const details = [
      i.reason ? `<strong>${i.reason}</strong>` : '',
      i.lesson_hour ? `Lesuur ${i.lesson_hour}` : '',
      i.hours ? `${i.hours}u` : '',
      i.teacher_involved ? `Lkr: ${i.teacher_involved}` : ''
    ].filter(Boolean).join(' • ');

    let presentTxt = i.present === true ? '✅ Ja' : (i.present === false ? '❌ Nee' : '-');
    let alertBadge = '';
    let rowHighlight = '';

    if (i.sanction_type === 'Ochtendmelding') {
      const filledDates = [i.step_1, i.step_2, i.step_3].filter(Boolean).length;
      const baseTxt = i.present === true ? '✅ Ja' : (i.present === false ? '❌ Nee' : '');
      const extraTxt = i.extra_agreed ? ' + extra' : '';
      presentTxt = `${baseTxt} (${filledDates}/3${extraTxt})`.trim();

      // Controleer of 7 dagen na datum van Melding 1 verstreken zijn
      if (i.step_1) {
        const step1Date = new Date(i.step_1);
        step1Date.setHours(0, 0, 0, 0);
        const daysSinceStep1 = Math.floor((today - step1Date) / (1000 * 60 * 60 * 24));
        const isComplete = filledDates === 3 && !i.extra_agreed;

        if (daysSinceStep1 >= 7 && !isComplete) {
          rowHighlight = 'background-color:#fef2f2;';
          alertBadge = `<br><span style="display:inline-block;margin-top:4px;padding:2px 6px;border-radius:4px;background:#fee2e2;color:#b91c1c;font-size:0.75rem;font-weight:600;">⚠️ ${daysSinceStep1} dagen sinds melding 1</span>`;
        }
      }
    }

    const notes = [
      i.remarks ? escapeHtml(i.remarks) : '',
      i.agreed_measure ? `<br><em>Maatregel: ${escapeHtml(i.agreed_measure)}</em>` : ''
    ].join('');

    return `
      <tr style="${rowHighlight}">
        <td>${i.incident_date}${alertBadge}</td>
        <td><strong>${escapeHtml(i.class_snapshot)}</strong></td>
        <td>${escapeHtml(i.students?.full_name || '-')}</td>
        <td><span class="pill pill-type">${i.sanction_type}</span></td>
        <td>${details || '-'}</td>
        <td>${escapeHtml(i.assigned_coach || '-')}</td>
        <td>${getStatusPill(i.status)}</td>
        <td>${presentTxt}</td>
        <td>${notes || '-'}</td>
        ${isOpvolger ? `<td><button class="btn btn-secondary btn-sm" onclick="openEditModal(${i.id})">Opvolgen</button></td>` : ''}
      </tr>
    `;
  }).join('') || '<tr><td colspan="10">Geen openstaande meldingen gevonden.</td></tr>';

    let presentTxt = i.present === true ? '✅ Ja' : (i.present === false ? '❌ Nee' : '-');
    if (i.sanction_type === 'Ochtendmelding') {
      const doneCount = [i.step_1, i.step_2, i.step_3, i.extra_agreed].filter(Boolean).length;
      const baseTxt = i.present === true ? '✅ Ja' : (i.present === false ? '❌ Nee' : '');
      presentTxt = `${baseTxt} (${doneCount}/4)`.trim();
    };
    const notes = [
      i.remarks ? escapeHtml(i.remarks) : '',
      i.agreed_measure ? `<br><em>Maatregel: ${escapeHtml(i.agreed_measure)}</em>` : ''
    ].join('');

    return `
      <tr>
        <td>${i.incident_date}</td>
        <td><strong>${escapeHtml(i.class_snapshot)}</strong></td>
        <td>${escapeHtml(i.students?.full_name || '-')}</td>
        <td><span class="pill pill-type">${i.sanction_type}</span></td>
        <td>${details || '-'}</td>
        <td>${escapeHtml(i.assigned_coach || '-')}</td>
        <td>${getStatusPill(i.status)}</td>
        <td>${presentTxt}</td>
        <td>${notes || '-'}</td>
        ${isOpvolger ? `<td><button class="btn btn-secondary btn-sm" onclick="openEditModal(${i.id})">Opvolgen</button></td>` : ''}
      </tr>
    `;
  }).join('') || '<tr><td colspan="10">Geen openstaande meldingen gevonden.</td></tr>';
}

function renderArchive() {
  const searchF = document.getElementById('archive-search').value.toLowerCase();
  const isOpvolger = ['opvolger', 'beheerder'].includes(currentProfile.role);

  const archived = allIncidents.filter(i => {
    if (i.status !== 'Afgehandeld') return false;
    const sName = (i.students?.full_name || '').toLowerCase();
    const cls = (i.class_snapshot || '').toLowerCase();
    return !searchF || sName.includes(searchF) || cls.includes(searchF);
  });

  document.getElementById('tbody-archive').innerHTML = archived.map(i => `
    <tr>
      <td>${i.incident_date}</td>
      <td>${escapeHtml(i.class_snapshot)}</td>
      <td>${escapeHtml(i.students?.full_name || '-')}</td>
      <td><span class="pill pill-type">${i.sanction_type}</span></td>
      <td>${escapeHtml(i.reason || '-')}</td>
      <td>${escapeHtml(i.assigned_coach || '-')}</td>
      <td>${escapeHtml(i.remarks || '')} ${i.agreed_measure ? '— <strong>' + escapeHtml(i.agreed_measure) + '</strong>' : ''}</td>
      ${isOpvolger ? `<td><button class="btn btn-ghost btn-sm" onclick="reopenIncident(${i.id})">Heropenen</button></td>` : ''}
    </tr>
  `).join('') || '<tr><td colspan="8">Geen afgehandelde meldingen.</td></tr>';
}

// ============================================================================
// NIEUWE MELDING & OPVOLGING BEWERKEN
// ============================================================================
function openNewModal() {
  document.getElementById('new-date').valueAsDate = new Date();
  document.getElementById('new-remarks').value = '';
  document.getElementById('new-teacher').value = '';
  document.getElementById('new-mail-by').value = currentProfile.full_name;
  toggleDynamicFields('new');
  document.getElementById('modal-new').classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function toggleDynamicFields(prefix) {
  const type = document.getElementById(`${prefix}-type`).value;
  document.getElementById(`group-${prefix}-hours-total`).classList.toggle('hidden', type !== 'Herstelmoment');
}

async function handleCreateIncident(e) {
  e.preventDefault();
  const classSel = document.getElementById('new-class');
  const classCode = classSel.options[classSel.selectedIndex]?.dataset.code || '';
  const studentId = parseInt(document.getElementById('new-student').value);
  const type = document.getElementById('new-type').value;

  const payload = {
    student_id: studentId,
    class_snapshot: classCode,
    sanction_type: type,
    incident_date: document.getElementById('new-date').value,
    lesson_hour: document.getElementById('new-hour').value || null,
    hours: type === 'Herstelmoment' ? parseFloat(document.getElementById('new-hours-total').value) : null,
    reason: document.getElementById('new-reason').value || null,
    teacher_involved: document.getElementById('new-teacher').value.trim() || null,
    mail_sent_by: document.getElementById('new-mail-by').value.trim() || null,
    assigned_coach: document.getElementById('new-coach').value || null,
    remarks: document.getElementById('new-remarks').value.trim() || null,
    reported_by: currentUser.id
  };

  const { error } = await db.from('incidents').insert([payload]);
  if (error) return alert('Fout bij opslaan: ' + error.message);

  closeModal('modal-new');
  await loadAllData();
}

function openEditModal(id) {
  const inc = allIncidents.find(x => x.id === id);
  if (!inc) return;

  document.getElementById('edit-id').value = inc.id;
  document.getElementById('edit-title').textContent = `${inc.students?.full_name} (${inc.class_snapshot}) — ${inc.sanction_type}`;
  document.getElementById('edit-status').value = inc.status;
  document.getElementById('edit-coach').value = inc.assigned_coach || '';
  document.getElementById('edit-present').value = inc.present === null ? '' : String(inc.present);
  document.getElementById('edit-reschedule').value = inc.reschedule_date || '';
  document.getElementById('edit-remarks').value = inc.remarks || '';
  document.getElementById('edit-measure').value = inc.agreed_measure || '';

 const isOchtend = inc.sanction_type === 'Ochtendmelding';
  document.getElementById('edit-ochtend-steps').classList.toggle('hidden', !isOchtend);
  document.getElementById('edit-step1').value = inc.step_1 || '';
  document.getElementById('edit-step2').value = inc.step_2 || '';
  document.getElementById('edit-step3').value = inc.step_3 || '';
  document.getElementById('edit-extra').checked = !!inc.extra_agreed;

  document.getElementById('modal-edit').classList.remove('hidden');
}

async function handleUpdateIncident(e) {
  e.preventDefault();
  const id = parseInt(document.getElementById('edit-id').value);
  const presVal = document.getElementById('edit-present').value;

  const updates = {
    status: document.getElementById('edit-status').value,
    assigned_coach: document.getElementById('edit-coach').value || null,
    present: presVal === '' ? null : (presVal === 'true'),
    reschedule_date: document.getElementById('edit-reschedule').value || null,
    remarks: document.getElementById('edit-remarks').value.trim() || null,
    agreed_measure: document.getElementById('edit-measure').value.trim() || null,
    step_1: document.getElementById('edit-step1').value || null,
    step_2: document.getElementById('edit-step2').value || null,
    step_3: document.getElementById('edit-step3').value || null,
    extra_agreed: document.getElementById('edit-extra').checked,
    updated_at: new Date().toISOString()
  };

  const { error } = await db.from('incidents').update(updates).eq('id', id);
  if (error) return alert('Fout bij bijwerken: ' + error.message);

  closeModal('modal-edit');
  await loadAllData();
}

async function reopenIncident(id) {
  await db.from('incidents').update({ status: 'Open' }).eq('id', id);
  await loadAllData();
}

// ============================================================================
// MEERMAALS SANCTIE (ESCALATIES)
// ============================================================================
function renderEscalations() {
  const showCompleted = document.getElementById('show-completed-escalations').checked;
  const uncompletedCount = allEscalations.filter(e => !e.completed).length;
  document.getElementById('badge-escalations').textContent = uncompletedCount;

  const list = allEscalations.filter(e => showCompleted || !e.completed);
  document.getElementById('tbody-escalations').innerHTML = list.map(e => `
    <tr>
      <td><strong>${escapeHtml(e.class_code || '-')}</strong></td>
      <td>${escapeHtml(e.full_name)}</td>
      <td><span class="pill pill-type">${e.sanction_type}</span></td>
      <td><strong>${e.threshold}x</strong></td>
      <td>${e.total_count}x geregistreerd</td>
      <td>
        <input type="date" value="${e.parents_contacted_at || ''}" 
          onchange="saveEscalation(${e.student_id}, '${e.sanction_type}', ${e.threshold}, 'parents_contacted_at', this.value)" />
      </td>
      <td>
        <input type="text" value="${escapeHtml(e.action_note || '')}" placeholder="Actie noteren..."
          onblur="saveEscalation(${e.student_id}, '${e.sanction_type}', ${e.threshold}, 'action_note', this.value)" />
      </td>
      <td>
        <input type="checkbox" ${e.completed ? 'checked' : ''}
          onchange="saveEscalation(${e.student_id}, '${e.sanction_type}', ${e.threshold}, 'completed', this.checked)" />
      </td>
    </tr>
  `).join('') || '<tr><td colspan="8">Geen openstaande drempeloverschrijdingen.</td></tr>';
}

async function saveEscalation(studentId, sanctionType, threshold, field, value) {
  const payload = {
    student_id: studentId,
    sanction_type: sanctionType,
    threshold: threshold,
    [field]: value === '' ? null : value,
    handled_by: currentUser.id,
    updated_at: new Date().toISOString()
  };

  const { error } = await db
    .from('escalations')
    .upsert(payload, { onConflict: 'student_id,sanction_type,threshold' });

  if (error) alert('Kon escalatie niet opslaan: ' + error.message);
  else await loadAllData();
}

// ============================================================================
// LEERLINGFICHE
// ============================================================================
function loadStudentFiche() {
  const studentId = parseInt(document.getElementById('fiche-student').value);
  const content = document.getElementById('fiche-content');
  if (!studentId) return content.classList.add('hidden');

  const records = allIncidents.filter(i => i.student_id === studentId);
  content.classList.remove('hidden');

  // Tellers per type berekenen
  const counts = {};
  records.forEach(r => { counts[r.sanction_type] = (counts[r.sanction_type] || 0) + 1; });

  const kpiHtml = Object.entries(counts).map(([type, count]) => `
    <div class="kpi-box">
      <div class="kpi-val">${count}x</div>
      <div class="kpi-lbl">${type}</div>
    </div>
  `).join('') || '<p>Geen meldingen geregistreerd voor deze leerling.</p>';

  document.getElementById('fiche-counters').innerHTML = kpiHtml;

  document.getElementById('tbody-fiche').innerHTML = records.map(r => `
    <tr>
      <td>${r.incident_date}</td>
      <td><span class="pill pill-type">${r.sanction_type}</span></td>
      <td>${r.lesson_hour ? 'Uur ' + r.lesson_hour : (r.hours ? r.hours + 'u' : '-')}</td>
      <td>${escapeHtml(r.reason || '-')}</td>
      <td>${getStatusPill(r.status)}</td>
      <td>${escapeHtml(r.remarks || '-')}</td>
      <td>${escapeHtml(r.agreed_measure || '-')}</td>
    </tr>
  `).join('');
}

// ============================================================================
// BEHEER & RECHTEN
// ============================================================================
async function loadUsersForAdmin() {
  const { data: users } = await db.from('profiles').select('*').order('full_name');
  document.getElementById('tbody-users').innerHTML = (users || []).map(u => `
    <tr>
      <td><strong>${escapeHtml(u.full_name)}</strong></td>
      <td>${escapeHtml(u.email)}</td>
      <td>
        <select onchange="updateUserRole('${u.id}', this.value)">
          <option value="melder" ${u.role === 'melder' ? 'selected' : ''}>Melder (enkel ingeven)</option>
          <option value="opvolger" ${u.role === 'opvolger' ? 'selected' : ''}>Opvolger (gedragscoach)</option>
          <option value="beheerder" ${u.role === 'beheerder' ? 'selected' : ''}>Beheerder</option>
        </select>
      </td>
    </tr>
  `).join('');
}

async function updateUserRole(userId, newRole) {
  const { error } = await db.from('profiles').update({ role: newRole }).eq('id', userId);
  if (error) alert('Fout bij wijzigen rol: ' + error.message);
}

async function handleAddStudent(e) {
  e.preventDefault();
  const full_name = document.getElementById('new-student-name').value.trim();
  const class_id = parseInt(document.getElementById('new-student-class').value);
  const { error } = await db.from('students').upsert({ full_name, class_id }, { onConflict: 'full_name,class_id' });
  if (error) return alert('Fout: ' + error.message);
  document.getElementById('new-student-name').value = '';
  alert('Leerling toegevoegd!');
  await loadReferenceData();
}

async function handleAddOption(e) {
  e.preventDefault();
  const category = document.getElementById('new-option-cat').value;
  const label = document.getElementById('new-option-label').value.trim();
  const { error } = await db.from('dropdown_options').insert([{ category, label, sort_order: 99 }]);
  if (error) return alert('Fout: ' + error.message);
  document.getElementById('new-option-label').value = '';
  alert('Optie toegevoegd!');
  await loadReferenceData();
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
