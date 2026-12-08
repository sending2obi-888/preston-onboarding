// Preston Automotive Onboarding — Responsive Web App Controller (Dual-Mode: Live Server + GitHub Pages Standalone)
import {
  standaloneApiRequest,
  importUrlClaimFromSearch,
  buildStandaloneAnalyticsCsv,
  exportStandaloneWorkspaceJson,
  importStandaloneWorkspaceJson,
  resetStandaloneWorkspace
} from './engine/standalone_api.mjs';

const state = {
  token: localStorage.getItem('pag_onboarding_token') || '',
  apiMode: '', // 'server' | 'standalone'
  backendApiBase: (localStorage.getItem('pag_backend_api_url') || '').trim().replace(/\/+$/, ''),
  user: null,
  meta: { locations: [], roles: [], careerPaths: {}, modules: [], scenarios: [], needsAdminSetup: false },
  articles: [],
  myPendingKbSubmissions: [],
  pendingKbApprovalCount: 0,
  showAddKbForm: false,
  favorites: [],
  moduleProgress: {},
  checkIns: [],
  coachingHistory: [],
  careerPath: null,
  cultureData: { announcements: [], cultureArticles: [] },
  managerHub: null,
  analytics: null,
  adminOverview: null,

  currentView: 'ask',
  pendingChallengeId: '',
  matchedClaimEmployee: null,
  lastQaResult: null,
  kbCategoryFilter: 'All',
  kbSearchFilter: '',
  cultureSubTab: 'announcements',
  favFilter: 'all',
  adminSubTab: 'users',

  // Active AI Role-Play Session
  activeScenarioId: 'rp-inbound-disclosure-price',
  rpMessages: [],
  rpCompleted: false,
  rpEvaluation: null
};

function getWebAppBaseUrl() {
  return new URL('./', window.location.href).href.replace(/\/+$/, '');
}

let apiModeDetectPromise = null;

async function ensureApiModeDetected() {
  if (state.apiMode) return state.apiMode;
  if (apiModeDetectPromise) return apiModeDetectPromise;

  apiModeDetectPromise = (async () => {
    const customBase = state.backendApiBase;
    const isGitHubPagesHost = /\.github\.io$/i.test(window.location.hostname);

    if (customBase || !isGitHubPagesHost) {
      const healthUrl = customBase ? `${customBase}/api/health` : './api/health';
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1800);
        const resp = await fetch(healthUrl, { signal: ctrl.signal, cache: 'no-store' });
        clearTimeout(timer);
        if (resp.ok) {
          const json = await resp.json().catch(() => null);
          if (json && json.ok) {
            state.apiMode = 'server';
            return 'server';
          }
        }
      } catch {
        // Fall through to full GitHub Pages standalone browser engine
      }
    }

    state.apiMode = 'standalone';
    await importUrlClaimFromSearch(window.location.search);
    return 'standalone';
  })();

  return apiModeDetectPromise;
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSimpleMarkdown(text) {
  const escaped = escapeHtml(text || '');
  const lines = escaped.split('\n');
  let html = '';
  let inList = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) { html += '</ul>'; inList = false; }
      continue;
    }
    const formattedInline = line
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code class="mono-text">$1</code>');

    if (line.startsWith('### ')) {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<h3>${formattedInline.slice(4)}</h3>`;
    } else if (/^[-•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${formattedInline.replace(/^([-•]|\d+\.)\s+/, '')}</li>`;
    } else {
      if (inList) { html += '</ul>'; inList = false; }
      html += `<p>${formattedInline}</p>`;
    }
  }
  if (inList) html += '</ul>';
  return html;
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast-msg';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

async function api(path, options = {}) {
  const mode = await ensureApiModeDetected();
  if (mode === 'standalone') {
    return standaloneApiRequest(path, options, state.token);
  }

  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const targetUrl = state.backendApiBase
    ? `${state.backendApiBase}${path}`
    : `.${path}`;
  const resp = await fetch(targetUrl, { ...options, headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

function isFavorited(itemType, itemId) {
  return state.favorites.some((f) => f.itemType === itemType && f.itemId === itemId);
}

async function toggleFavoriteItem(item) {
  try {
    const res = await api('/api/favorites/toggle', {
      method: 'POST',
      body: JSON.stringify(item)
    });
    state.favorites = res.favorites || [];
    updateNavBadges();
    showToast(res.favorited ? 'Saved to Favorites' : 'Removed from Favorites');
    renderCurrentView();
  } catch (err) {
    showToast(err.message);
  }
}

function updateNavBadges() {
  const badge = document.getElementById('nav-fav-count');
  if (badge) badge.textContent = String(state.favorites.length);
  const mgrKbBadge = document.getElementById('nav-mgr-kb-badge');
  if (mgrKbBadge) {
    mgrKbBadge.textContent = String(state.pendingKbApprovalCount || 0);
    mgrKbBadge.classList.toggle('hidden', !(state.pendingKbApprovalCount > 0));
  }
}

function openModal(title, htmlContent) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = htmlContent;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
}

// =========================================================
// AUTHENTICATION & SETUP FLOWS
// =========================================================
function setAuthError(msg = '') {
  const el = document.getElementById('auth-error-banner');
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

function switchAuthTab(mode) {
  setAuthError('');
  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode || (mode.startsWith('forgot-') && btn.dataset.mode === 'login'));
  });
  const bootForm = document.getElementById('form-admin-bootstrap');
  if (bootForm) bootForm.classList.toggle('hidden', mode !== 'admin-setup');
  document.getElementById('form-login').classList.toggle('hidden', mode !== 'login');
  document.getElementById('form-forgot-request').classList.toggle('hidden', mode !== 'forgot-request');
  document.getElementById('form-forgot-confirm').classList.toggle('hidden', mode !== 'forgot-confirm');
  document.getElementById('form-new-emp-verify').classList.toggle('hidden', mode !== 'new-employee');
  document.getElementById('form-new-emp-activate').classList.add('hidden');
  document.getElementById('form-admin-invite').classList.toggle('hidden', mode !== 'admin-invite');
  document.getElementById('form-2fa-verify').classList.add('hidden');
}

function show2faPrompt({ challengeId, maskedPhone, outboxVerificationCode }) {
  state.pendingChallengeId = challengeId;
  const bootForm = document.getElementById('form-admin-bootstrap');
  if (bootForm) bootForm.classList.add('hidden');
  document.getElementById('form-login').classList.add('hidden');
  document.getElementById('form-forgot-request').classList.add('hidden');
  document.getElementById('form-forgot-confirm').classList.add('hidden');
  document.getElementById('form-new-emp-verify').classList.add('hidden');
  document.getElementById('form-new-emp-activate').classList.add('hidden');
  document.getElementById('form-admin-invite').classList.add('hidden');
  document.getElementById('form-2fa-verify').classList.remove('hidden');

  document.getElementById('otp-destination-text').textContent =
    `Enter the 6-digit SMS code sent to ${maskedPhone || 'your phone'}.`;

  const previewBanner = document.getElementById('otp-outbox-preview');
  if (outboxVerificationCode) {
    previewBanner.innerHTML = `
      <span><strong>Instant Outbox SMS Code:</strong> <code class="mono-text">${escapeHtml(outboxVerificationCode)}</code></span>
      <button type="button" id="btn-autofill-otp" class="btn btn-secondary btn-sm">Use Code</button>
    `;
    previewBanner.classList.remove('hidden');
    document.getElementById('btn-autofill-otp').onclick = () => {
      document.getElementById('otp-code-input').value = outboxVerificationCode;
    };
  } else {
    previewBanner.classList.add('hidden');
  }
  document.getElementById('otp-code-input').value = '';
  document.getElementById('otp-code-input').focus();
}

async function enterAuthenticatedSession(token) {
  state.token = token;
  localStorage.setItem('pag_onboarding_token', token);
  await bootstrapSession();
}

async function bootstrapSession() {
  await ensureApiModeDetected();
  try {
    const meta = await api('/api/meta');
    state.meta = meta;
    populateSetupDropdowns();
  } catch {}

  const adminSetupTab = document.getElementById('tab-auth-admin-setup');
  if (adminSetupTab) {
    adminSetupTab.classList.toggle('hidden', !state.meta?.needsAdminSetup);
  }

  if (!state.token) {
    showAuthScreen();
    return;
  }

  try {
    const me = await api('/api/auth/me');
    state.user = me.user;
    state.favorites = me.favorites || [];
    state.moduleProgress = me.moduleProgress || {};
    state.checkIns = me.checkIns || [];
    state.coachingHistory = me.coachingHistory || [];
    state.careerPath = me.careerPath;
    state.myPendingKbSubmissions = me.myPendingKbSubmissions || [];
    state.pendingKbApprovalCount = me.pendingKbApprovalCount || 0;

    const kbRes = await api('/api/kb/articles');
    state.articles = kbRes.articles || [];
    if (kbRes.myPendingKbSubmissions) state.myPendingKbSubmissions = kbRes.myPendingKbSubmissions;
    if (kbRes.pendingKbApprovalCount !== undefined) state.pendingKbApprovalCount = kbRes.pendingKbApprovalCount;

    if (!state.user.onboardingCompleted) {
      showSetupWizard();
    } else {
      showWorkspace();
    }
  } catch {
    state.token = '';
    localStorage.removeItem('pag_onboarding_token');
    showAuthScreen();
  }
}

function populateSetupDropdowns() {
  const locSelect = document.getElementById('setup-location');
  const roleSelect = document.getElementById('setup-role');
  if (locSelect && state.meta.locations.length) {
    locSelect.innerHTML = state.meta.locations
      .map((l) => `<option value="${escapeHtml(l.name)}">${escapeHtml(l.name)} (${escapeHtml(l.city)})</option>`)
      .join('');
  }
  if (roleSelect && state.meta.roles.length) {
    roleSelect.innerHTML = state.meta.roles
      .map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`)
      .join('');
  }
}

function showAuthScreen() {
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('setup-wizard-screen').classList.add('hidden');
  document.getElementById('app-workspace').classList.add('hidden');

  const adminSetupTab = document.getElementById('tab-auth-admin-setup');
  if (adminSetupTab) {
    adminSetupTab.classList.toggle('hidden', !state.meta?.needsAdminSetup);
  }

  const params = new URLSearchParams(window.location.search);
  const inviteCode = params.get('adminInvite');
  const inviteEmail = params.get('email');
  const empNoParam = params.get('empNo');
  if (inviteCode) {
    switchAuthTab('admin-invite');
    document.getElementById('invite-code-input').value = inviteCode;
    if (inviteEmail) document.getElementById('invite-email-input').value = inviteEmail;
  } else if (params.get('newEmployee') === '1' || empNoParam) {
    switchAuthTab('new-employee');
    if (inviteEmail) document.getElementById('claim-email').value = inviteEmail;
    if (empNoParam) document.getElementById('claim-emp-no').value = empNoParam;
  } else if (state.meta?.needsAdminSetup) {
    switchAuthTab('admin-setup');
  } else {
    switchAuthTab('login');
  }
}

function showSetupWizard() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('setup-wizard-screen').classList.remove('hidden');
  document.getElementById('app-workspace').classList.add('hidden');

  if (state.user) {
    if (state.user.location) document.getElementById('setup-location').value = state.user.location;
    if (state.user.jobRole) document.getElementById('setup-role').value = state.user.jobRole;
    document.getElementById('setup-start-date').value = state.user.startDate || new Date().toISOString().slice(0, 10);
    document.getElementById('setup-supervisor').value = state.user.supervisorName || 'Theresa Whalen';
    document.getElementById('setup-supervisor-email').value = state.user.supervisorEmail || 'twhalen@prestonmotor.com';
  }
}

function showWorkspace() {
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('setup-wizard-screen').classList.add('hidden');
  document.getElementById('app-workspace').classList.remove('hidden');

  const u = state.user;
  const initials = u.name.split(' ').map((p) => p[0] || '').join('').slice(0, 2).toUpperCase();
  document.getElementById('sidebar-user-initials').textContent = initials;
  document.getElementById('sidebar-user-name').textContent = u.name;
  document.getElementById('sidebar-user-empno').textContent = `Emp #${u.employeeNumber}`;
  document.getElementById('sidebar-location-sub').textContent = u.location || 'Preston Auto Group';
  document.getElementById('topbar-emp-badge').textContent = `Emp #${u.employeeNumber}`;
  document.getElementById('topbar-loc-badge').textContent = u.location || 'Preston Automotive Group';

  const isLeader = u.roleType === 'admin' || u.roleType === 'manager';
  const isAdmin = u.roleType === 'admin';
  document.getElementById('nav-leadership-divider').classList.toggle('hidden', !isLeader);
  document.getElementById('nav-btn-manager').classList.toggle('hidden', !isLeader);
  document.getElementById('nav-btn-analytics').classList.toggle('hidden', !isLeader);
  document.getElementById('nav-btn-admin').classList.toggle('hidden', !isAdmin);

  updateNavBadges();
  resetRoleplayConversation(state.activeScenarioId);
  navigateToView(state.currentView);
}

// =========================================================
// VIEW ROUTING
// =========================================================
const VIEW_META = {
  ask: {
    title: 'Ask Preston Knowledge Base',
    subtitle: 'Natural-language answers grounded in Preston SOPs, CDK & VinSolutions guides, and store policies.'
  },
  culture: {
    title: 'Culture & Compliance Hub',
    subtitle: 'Company announcements, Employee Handbook, Code of Conduct, and confidential concern reporting.'
  },
  sales: {
    title: 'Sales Consultants Training Hub',
    subtitle: 'CRM mastery, product walk-arounds, 12-step deal shadowing, F&I referrals, CSI expectations & call disclosures.'
  },
  roleplay: {
    title: 'AI Role-Play Simulations & Coaching',
    subtitle: 'Practice mandatory call disclosures and live prospect objections with instant coaching notes.'
  },
  favorites: {
    title: 'Saved Favorites',
    subtitle: 'Quick access to your bookmarked Q&A answers, SOPs, training modules, and policies.'
  },
  account: {
    title: 'Account, Readiness & Career Path',
    subtitle: 'Your dealership location, employee number, provisioned logins, Culture Mentor, and career progression.'
  },
  manager: {
    title: 'Manager Workflow Automation & Retention',
    subtitle: 'Automated Week 1 to Day 180 check-ins, weekly coaching digests, stay interviews, and anniversary recognition.'
  },
  analytics: {
    title: 'Predictive Workforce Analytics',
    subtitle: 'Unified HR, timekeeping, training, and DMS ramp telemetry flagging turnover risk before resignation.'
  },
  admin: {
    title: 'Administrator Back-End Portal',
    subtitle: 'Register new employees, invite admins, and inspect employee search logs and AI coaching feedback.'
  }
};

async function navigateToView(viewKey) {
  state.currentView = viewKey;
  document.querySelectorAll('#primary-nav-list .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewKey);
  });
  const meta = VIEW_META[viewKey] || VIEW_META.ask;
  document.getElementById('stage-page-title').textContent = meta.title;
  document.getElementById('stage-page-subtitle').textContent = meta.subtitle;

  if (viewKey === 'culture') {
    state.cultureData = await api('/api/culture/hub').catch(() => state.cultureData);
  } else if (viewKey === 'manager') {
    state.managerHub = await api('/api/manager/hub').catch(() => null);
  } else if (viewKey === 'analytics') {
    state.analytics = await api('/api/analytics/workforce').catch(() => null);
  } else if (viewKey === 'admin') {
    state.adminOverview = await api('/api/admin/overview').catch(() => null);
  }

  renderCurrentView();
}

function renderCurrentView() {
  const stage = document.getElementById('stage-content');
  switch (state.currentView) {
    case 'ask': return renderAskView(stage);
    case 'culture': return renderCultureView(stage);
    case 'sales': return renderSalesView(stage);
    case 'roleplay': return renderRoleplayView(stage);
    case 'favorites': return renderFavoritesView(stage);
    case 'account': return renderAccountView(stage);
    case 'manager': return renderManagerView(stage);
    case 'analytics': return renderAnalyticsView(stage);
    case 'admin': return renderAdminView(stage);
    default: return renderAskView(stage);
  }
}

const KB_STANDARD_CATEGORIES = [
  'CRM & Systems',
  'Sales Process',
  'Compliance & Disclosures',
  'Handbook & Culture',
  'Product & Lot Operations',
  'Sales Consultants'
];

function getArticleCategories(art) {
  if (!art) return ['CRM & Systems'];
  if (Array.isArray(art.categories) && art.categories.length > 0) {
    return [...new Set(art.categories.map((c) => String(c || '').trim()).filter(Boolean))];
  }
  const raw = String(art.category || '').trim();
  if (!raw) return ['CRM & Systems'];
  const split = raw.split(/\s*•\s*/).map((c) => c.trim()).filter(Boolean);
  return split.length > 0 ? [...new Set(split)] : ['CRM & Systems'];
}

function renderCategoryBadges(art, badgeClass = 'badge-neutral') {
  return `<span class="badge-row">${getArticleCategories(art)
    .map((c) => `<span class="badge ${badgeClass}">${escapeHtml(c)}</span>`)
    .join('')}</span>`;
}

const KB_MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getArticleDateLabel(art) {
  if (!art) return 'Feb 15, 2026';
  if (typeof art.uploadedDateLabel === 'string' && art.uploadedDateLabel.trim()) {
    return art.uploadedDateLabel.trim();
  }
  if (typeof art.primaryArticle?.uploadedDateLabel === 'string' && art.primaryArticle.uploadedDateLabel.trim()) {
    return art.primaryArticle.uploadedDateLabel.trim();
  }
  const raw =
    art.updatedAt ||
    art.reviewedAt ||
    art.uploadedAt ||
    art.createdAt ||
    art.primaryArticle?.updatedAt ||
    art.primaryArticle?.reviewedAt ||
    art.primaryArticle?.uploadedAt ||
    art.primaryArticle?.createdAt ||
    '2026-02-15T14:00:00Z';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10) || 'Feb 15, 2026';
  return `${KB_MONTH_LABELS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

function renderMultiCategoryPickerHtml(inputName, defaultSelected = ['CRM & Systems']) {
  const available = Array.isArray(state.meta?.kbCategories) && state.meta.kbCategories.length
    ? state.meta.kbCategories
    : KB_STANDARD_CATEGORIES;
  const selectedSet = new Set(defaultSelected);
  return `
    <div class="kb-category-grid" role="group" aria-label="Knowledge Base Categories">
      ${available.map((cat) => {
        const isChecked = selectedSet.has(cat);
        return `
          <label class="kb-cat-option ${isChecked ? 'selected' : ''}">
            <input type="checkbox" name="${escapeHtml(inputName)}" value="${escapeHtml(cat)}" ${isChecked ? 'checked' : ''} />
            <span>${escapeHtml(cat)}</span>
          </label>
        `;
      }).join('')}
    </div>
  `;
}

function wireMultiCategoryPicker(container, inputName) {
  if (!container) return;
  container.querySelectorAll(`input[name="${inputName}"]`).forEach((cb) => {
    cb.onchange = () => {
      cb.closest('.kb-cat-option')?.classList.toggle('selected', cb.checked);
    };
  });
}

function readSelectedCategories(container, inputName) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(`input[name="${inputName}"]:checked`))
    .map((cb) => cb.value.trim())
    .filter(Boolean);
}

// =========================================================
// VIEW 1: ASK PRESTON NATURAL-LANGUAGE KNOWLEDGE BASE
// =========================================================
function renderAskView(stage) {
  const categories = [
    'All',
    ...new Set([
      ...(Array.isArray(state.meta?.kbCategories) && state.meta.kbCategories.length ? state.meta.kbCategories : KB_STANDARD_CATEGORIES),
      ...state.articles.flatMap((a) => getArticleCategories(a))
    ])
  ];
  const filteredArticles = state.articles.filter((a) => {
    const artCats = getArticleCategories(a);
    const matchCat = state.kbCategoryFilter === 'All' || artCats.includes(state.kbCategoryFilter);
    const q = state.kbSearchFilter.toLowerCase();
    const matchText =
      !q ||
      a.title.toLowerCase().includes(q) ||
      (a.summary || '').toLowerCase().includes(q) ||
      artCats.some((c) => c.toLowerCase().includes(q)) ||
      (a.tags || []).some((t) => t.toLowerCase().includes(q));
    return matchCat && matchText;
  });

  const samplePrompts = [
    'How do I log into CDK Modern Retail CRM on mobile and add a customer?',
    'What are the required call disclosures on inbound and outbound calls?',
    'When do I push to AutoFi and bring trade keys to the manager?',
    'Can I transfer an existing customer on the VinSolutions mobile app?',
    'What do I do if the internet goes down at the dealership?',
    'What is our Day 1 dress code and minimum commission?'
  ];

  const qaHtml = state.lastQaResult
    ? (() => {
        const qaId = `qa-${state.lastQaResult.query.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;
        const fav = isFavorited('qa', qaId);
        const primaryDate = getArticleDateLabel(state.lastQaResult.primaryArticle || state.lastQaResult);
        return `
          <article class="answer-result-box" id="nl-answer-card">
            <div class="card-header-row">
              <div>
                <div class="badge-row">
                  <span class="badge badge-info">Grounded Answer</span>
                  <span class="badge badge-ok">Uploaded / Updated: ${escapeHtml(primaryDate)}</span>
                  ${getArticleCategories(state.lastQaResult.primaryArticle).map((c) => `<span class="badge badge-neutral">${escapeHtml(c)}</span>`).join('')}
                </div>
                <h3 style="margin-top:0.45rem;">${escapeHtml(state.lastQaResult.query)}</h3>
              </div>
              <button type="button" id="btn-fav-qa" class="fav-star-btn ${fav ? 'favorited' : ''}">
                ${fav ? '★ Favorited' : '☆ Favorite Answer'}
              </button>
            </div>
            <div class="formatted-md">${formatSimpleMarkdown(state.lastQaResult.answer)}</div>
            <div style="margin-top:0.9rem; padding-top:0.75rem; border-top:1px solid var(--border-subtle); display:flex; flex-wrap:wrap; gap:0.45rem; align-items:center;">
              <span style="font-size:0.78rem; color:var(--text-secondary); font-weight:600;">Matched Sources:</span>
              ${state.lastQaResult.citations.map((c) => `
                <button type="button" class="prompt-chip btn-open-citation" data-article-id="${escapeHtml(c.id)}">
                  ${escapeHtml(c.title)} • Updated ${escapeHtml(getArticleDateLabel(c))} (${c.relevanceScore}%)
                </button>
              `).join('')}
            </div>
          </article>
        `;
      })()
    : '';

  const isAdmin = state.user?.roleType === 'admin';

  const addKbFormHtml = state.showAddKbForm
    ? `
      <section class="surface-card" id="add-kb-composer-card" style="border-color:hsl(215, 70%, 74%);">
        <div class="card-header-row">
          <div>
            <span class="badge ${isAdmin ? 'badge-ok' : 'badge-warn'}">
              ${isAdmin ? 'Admin Direct Publish — Visible to All Users Immediately' : 'Team Submission — Sent to All Admins for Approval'}
            </span>
            <h2 style="margin-top:0.45rem;">Add Information to Knowledge Base</h2>
            <p class="stage-subtitle">
              ${isAdmin
                ? 'Entries you save as an Administrator become searchable and visible across Preston immediately.'
                : 'Your submission notifies all Administrators and appears at the top of the Manager page for approval.'}
            </p>
          </div>
          <button type="button" id="btn-close-add-kb" class="btn btn-secondary btn-sm">Cancel</button>
        </div>

        <form id="form-submit-kb">
          <div class="form-row-2">
            <div class="form-group">
              <label for="kb-sub-title">Topic or SOP Title *</label>
              <input type="text" id="kb-sub-title" required placeholder="e.g. Lincoln Loaners" />
            </div>
            <div class="form-group">
              <label for="kb-sub-tags">Search Keywords / Tags (comma-separated)</label>
              <input type="text" id="kb-sub-tags" placeholder="e.g. lincoln, loaner, loaners, service loaner" />
            </div>
          </div>

          <div class="form-group">
            <label>Categories * <span style="font-weight:400; color:var(--text-secondary);">(Choose one or more categories for this entry)</span></label>
            ${renderMultiCategoryPickerHtml('kb-sub-categories', ['CRM & Systems'])}
          </div>

          <div class="form-group">
            <label for="kb-sub-direct">Quick Direct Answer / Takeaway * (Used by Natural-Language Q&amp;A)</label>
            <textarea id="kb-sub-direct" rows="3" required placeholder="Write a clear 2–4 sentence answer summarizing the exact rule or procedure..."></textarea>
          </div>

          <div class="form-group">
            <label for="kb-sub-content">Full Step-by-Step Guide / Details (Optional)</label>
            <textarea id="kb-sub-content" rows="4" placeholder="Add numbered steps, scripts, or bullet points..."></textarea>
          </div>

          <div style="display:flex; justify-content:flex-end; gap:0.65rem;">
            <button type="submit" id="btn-save-kb-entry" class="btn btn-primary">
              ${isAdmin ? 'Publish Immediately to All Users' : 'Submit for Admin Approval'}
            </button>
          </div>
        </form>
      </section>
    `
    : '';

  const myPendingHtml = !isAdmin && state.myPendingKbSubmissions.length > 0
    ? `
      <section class="surface-card" style="background:var(--status-warn-bg); border-color:hsl(38, 78%, 76%);">
        <div class="card-header-row" style="margin-bottom:0.5rem;">
          <div>
            <span class="badge badge-warn">Awaiting Admin Approval (${state.myPendingKbSubmissions.length})</span>
            <h3 style="margin-top:0.35rem; margin-bottom:0;">Your Pending Knowledge Base Submissions</h3>
          </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:0.5rem;">
          ${state.myPendingKbSubmissions.map((sub) => `
            <div style="background:#ffffff; padding:0.7rem 0.9rem; border-radius:8px; border:1px solid var(--border-subtle); font-size:0.85rem;">
              <div style="display:flex; flex-wrap:wrap; gap:0.45rem; align-items:center;">
                <strong>${escapeHtml(sub.title)}</strong>
                ${renderCategoryBadges(sub, 'badge-neutral')}
                <span class="badge badge-info">Uploaded ${escapeHtml(getArticleDateLabel(sub))}</span>
              </div>
              <div style="color:var(--text-secondary); margin-top:0.25rem;">${escapeHtml(sub.directAnswer)}</div>
            </div>
          `).join('')}
        </div>
      </section>
    `
    : '';

  stage.innerHTML = `
    <section class="surface-card">
      <div class="card-header-row">
        <div>
          <h2>Ask Any Question in Natural Language</h2>
          <p class="stage-subtitle">Your question is parsed automatically to retrieve exact Preston Automotive Group procedures, scripts, and policies with upload/update dates.</p>
        </div>
        <button type="button" id="btn-toggle-add-kb" class="btn ${state.showAddKbForm ? 'btn-secondary' : 'btn-primary'} btn-sm">
          ${state.showAddKbForm ? 'Close Editor' : '+ Add to Knowledge Base'}
        </button>
      </div>

      <form id="form-nl-ask" class="nl-ask-bar">
        <input type="text" id="input-nl-question" placeholder="e.g., What is the latest policy regarding Lincoln loaners?" value="${escapeHtml(state.lastQaResult?.query || '')}" required />
        <button type="submit" id="btn-nl-ask" class="btn btn-primary btn-lg">Ask Preston</button>
      </form>

      <div class="prompt-chips">
        ${samplePrompts.map((p) => `<button type="button" class="prompt-chip sample-q-chip" data-q="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}
      </div>

      ${qaHtml}
    </section>

    ${addKbFormHtml}
    ${myPendingHtml}

    <section class="surface-card">
      <div class="card-header-row">
        <div>
          <h2>Knowledge Base &amp; SOP Library</h2>
          <p class="stage-subtitle">Sourced from Preston Drive Knowledge Base, CDK &amp; VinSolutions SOPs, 12 Steps to the Sale, and Employee Handbook — showing when each entry was uploaded or last updated.</p>
        </div>
        <div style="min-width:240px;">
          <input type="text" id="input-kb-filter" placeholder="Filter guides by keyword..." value="${escapeHtml(state.kbSearchFilter)}" />
        </div>
      </div>

      <div class="sub-tabs">
        ${categories.map((cat) => `
          <button type="button" class="sub-tab kb-cat-tab ${state.kbCategoryFilter === cat ? 'active' : ''}" data-cat="${escapeHtml(cat)}">
            ${escapeHtml(cat)}
          </button>
        `).join('')}
      </div>

      <div class="grid-2">
        ${filteredArticles.map((art) => {
          const fav = isFavorited('kb_article', art.id);
          const dateLabel = getArticleDateLabel(art);
          return `
            <article class="surface-card" style="margin-bottom:0;">
              <div class="card-header-row">
                <div style="display:flex; flex-wrap:wrap; gap:0.35rem; align-items:center;">
                  ${renderCategoryBadges(art, 'badge-neutral')}
                  <span class="badge badge-info">Updated ${escapeHtml(dateLabel)}</span>
                </div>
                <button type="button" class="fav-star-btn btn-fav-article ${fav ? 'favorited' : ''}" data-id="${escapeHtml(art.id)}">
                  ${fav ? '★ Saved' : '☆ Favorite'}
                </button>
              </div>
              <h3>${escapeHtml(art.title)}</h3>
              <p style="font-size:0.88rem; color:var(--text-secondary);">${escapeHtml(art.summary || art.directAnswer.slice(0, 150))}</p>
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-top:0.85rem;">
                <span style="font-size:0.76rem; color:var(--text-muted);">${escapeHtml(art.source)} • Uploaded / Updated: <strong>${escapeHtml(dateLabel)}</strong></span>
                <button type="button" class="btn btn-secondary btn-sm btn-read-article" data-id="${escapeHtml(art.id)}">Read Full Guide</button>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    </section>
  `;

  document.getElementById('btn-toggle-add-kb').onclick = () => {
    state.showAddKbForm = !state.showAddKbForm;
    renderAskView(stage);
  };

  const closeAddKbBtn = document.getElementById('btn-close-add-kb');
  if (closeAddKbBtn) {
    closeAddKbBtn.onclick = () => {
      state.showAddKbForm = false;
      renderAskView(stage);
    };
  }

  const submitKbForm = document.getElementById('form-submit-kb');
  if (submitKbForm) {
    wireMultiCategoryPicker(submitKbForm, 'kb-sub-categories');
    submitKbForm.onsubmit = async (e) => {
      e.preventDefault();
      const selectedCategories = readSelectedCategories(submitKbForm, 'kb-sub-categories');
      if (selectedCategories.length === 0) {
        showToast('Please select at least one category for this Knowledge Base entry.');
        return;
      }
      const saveBtn = document.getElementById('btn-save-kb-entry');
      saveBtn.disabled = true;
      try {
        const res = await api('/api/kb/submit', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('kb-sub-title').value,
            categories: selectedCategories,
            category: selectedCategories.join(' • '),
            tags: document.getElementById('kb-sub-tags').value,
            directAnswer: document.getElementById('kb-sub-direct').value,
            content: document.getElementById('kb-sub-content').value
          })
        });
        state.articles = res.articles || state.articles;
        state.myPendingKbSubmissions = res.myPendingKbSubmissions || [];
        if (res.pendingKbApprovalCount !== undefined) {
          state.pendingKbApprovalCount = res.pendingKbApprovalCount;
          updateNavBadges();
        }
        state.showAddKbForm = false;
        showToast(
          res.publishedImmediately
            ? 'Published to Knowledge Base! Visible to all users immediately.'
            : `Submitted for approval! Notification sent to ${res.notifiedAdminCount || 'all'} Admin(s).`
        );
        renderAskView(stage);
      } catch (err) {
        showToast(err.message);
        saveBtn.disabled = false;
      }
    };
  }

  document.getElementById('form-nl-ask').onsubmit = async (e) => {
    e.preventDefault();
    const q = document.getElementById('input-nl-question').value.trim();
    if (!q) return;
    const btn = document.getElementById('btn-nl-ask');
    btn.disabled = true;
    btn.textContent = 'Parsing...';
    try {
      state.lastQaResult = await api('/api/kb/ask', {
        method: 'POST',
        body: JSON.stringify({ query: q })
      });
      renderAskView(stage);
    } catch (err) {
      showToast(err.message);
      btn.disabled = false;
      btn.textContent = 'Ask Preston';
    }
  };

  stage.querySelectorAll('.sample-q-chip').forEach((chip) => {
    chip.onclick = () => {
      document.getElementById('input-nl-question').value = chip.dataset.q;
      document.getElementById('form-nl-ask').requestSubmit();
    };
  });

  const favQaBtn = document.getElementById('btn-fav-qa');
  if (favQaBtn && state.lastQaResult) {
    favQaBtn.onclick = () => {
      const qaId = `qa-${state.lastQaResult.query.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;
      toggleFavoriteItem({
        itemType: 'qa',
        itemId: qaId,
        title: `Q: ${state.lastQaResult.query}`,
        category: getArticleCategories(state.lastQaResult.primaryArticle).join(' • '),
        summary: state.lastQaResult.answer,
        payload: state.lastQaResult
      });
    };
  }

  document.getElementById('input-kb-filter').oninput = (e) => {
    state.kbSearchFilter = e.target.value;
    renderAskView(stage);
    const input = document.getElementById('input-kb-filter');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };

  stage.querySelectorAll('.kb-cat-tab').forEach((btn) => {
    btn.onclick = () => {
      state.kbCategoryFilter = btn.dataset.cat;
      renderAskView(stage);
    };
  });

  stage.querySelectorAll('.btn-fav-article').forEach((btn) => {
    btn.onclick = () => {
      const art = state.articles.find((a) => a.id === btn.dataset.id);
      if (!art) return;
      toggleFavoriteItem({
        itemType: 'kb_article',
        itemId: art.id,
        title: art.title,
        category: getArticleCategories(art).join(' • '),
        summary: art.directAnswer,
        payload: art
      });
    };
  });

  const openArticleModal = (artId) => {
    const art = state.articles.find((a) => a.id === artId);
    if (!art) return;
    openModal(art.title, `
      <div style="margin-bottom:0.85rem; display:flex; flex-wrap:wrap; align-items:center; gap:0.5rem;">
        ${renderCategoryBadges(art, 'badge-info')}
        <span class="badge badge-ok">Uploaded / Updated: ${escapeHtml(getArticleDateLabel(art))}</span>
        <span style="font-size:0.8rem; color:var(--text-muted);">Source: ${escapeHtml(art.source)}</span>
      </div>
      <div class="matched-emp-box" style="color:var(--text-primary); background:var(--brand-cobalt-soft);">
        <strong>Quick Takeaway:</strong> ${escapeHtml(art.directAnswer)}
      </div>
      <div class="formatted-md">${formatSimpleMarkdown(art.content)}</div>
    `);
  };

  stage.querySelectorAll('.btn-read-article').forEach((btn) => {
    btn.onclick = () => openArticleModal(btn.dataset.id);
  });
  stage.querySelectorAll('.btn-open-citation').forEach((btn) => {
    btn.onclick = () => openArticleModal(btn.dataset.articleId);
  });
}

// =========================================================
// VIEW 2: CULTURE & COMPLIANCE HUB
// =========================================================
function renderCultureView(stage) {
  const isLeader = state.user.roleType === 'admin' || state.user.roleType === 'manager';
  const handbook = state.articles.find((a) => a.id === 'kb-employee-handbook') || state.cultureData.cultureArticles[0];
  const conduct = state.articles.find((a) => a.id === 'kb-code-of-conduct');
  const mentoring = state.articles.find((a) => a.id === 'kb-mentoring-pag1500');

  let bodyHtml = '';

  if (state.cultureSubTab === 'announcements') {
    bodyHtml = `
      ${isLeader ? `
        <section class="surface-card">
          <h3>Post Company or Rooftop Announcement</h3>
          <form id="form-new-announcement" style="margin-top:0.85rem;">
            <div class="form-row-2">
              <div class="form-group">
                <label for="ann-title">Headline</label>
                <input type="text" id="ann-title" required placeholder="e.g. Saturday Morning Spiff & Celebration Bay Contest" />
              </div>
              <div class="form-group">
                <label for="ann-scope">Location Scope</label>
                <input type="text" id="ann-scope" value="All Preston Locations" />
              </div>
            </div>
            <div class="form-group">
              <label for="ann-body">Message</label>
              <textarea id="ann-body" rows="3" required placeholder="Share updates with the team..."></textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Publish Announcement</button>
          </form>
        </section>
      ` : ''}

      <div class="grid-2">
        ${(state.cultureData.announcements || []).map((ann) => `
          <article class="surface-card" style="margin-bottom:0;">
            <div class="card-header-row">
              <span class="badge ${ann.pinned ? 'badge-info' : 'badge-neutral'}">${ann.pinned ? 'Pinned • ' : ''}${escapeHtml(ann.category)}</span>
              <span style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(ann.locationScope)}</span>
            </div>
            <h3>${escapeHtml(ann.title)}</h3>
            <p style="color:var(--text-secondary); font-size:0.92rem;">${escapeHtml(ann.body)}</p>
            <span style="font-size:0.78rem; color:var(--text-muted);">Posted by ${escapeHtml(ann.authorName)} • ${new Date(ann.createdAt).toLocaleDateString()}</span>
          </article>
        `).join('')}
      </div>
    `;
  } else if (state.cultureSubTab === 'handbook') {
    const favHb = handbook && isFavorited('handbook', handbook.id);
    bodyHtml = `
      <article class="surface-card">
        <div class="card-header-row">
          <div>
            <div class="badge-row" style="margin-bottom:0.35rem;">
              <span class="section-eyebrow" style="margin:0;">Official Employee Handbook</span>
              ${handbook ? `<span class="badge badge-info">Updated ${escapeHtml(getArticleDateLabel(handbook))}</span>` : ''}
            </div>
            <h2>${escapeHtml(handbook?.title || 'Preston Employee Handbook')}</h2>
          </div>
          ${handbook ? `<button type="button" id="btn-fav-handbook" class="fav-star-btn ${favHb ? 'favorited' : ''}">${favHb ? '★ Favorited' : '☆ Favorite Handbook'}</button>` : ''}
        </div>
        <div class="formatted-md">${formatSimpleMarkdown(handbook?.content || '')}</div>
      </article>
      ${mentoring ? `
        <article class="surface-card">
          <div class="badge-row" style="margin-bottom:0.35rem;">
            <span class="section-eyebrow" style="margin:0;">Mentorship &amp; Community</span>
            <span class="badge badge-info">Updated ${escapeHtml(getArticleDateLabel(mentoring))}</span>
          </div>
          <h2>${escapeHtml(mentoring.title)}</h2>
          <div class="formatted-md">${formatSimpleMarkdown(mentoring.content)}</div>
        </article>
      ` : ''}
    `;
  } else if (state.cultureSubTab === 'conduct') {
    const favConduct = conduct && isFavorited('handbook', conduct.id);
    bodyHtml = `
      <article class="surface-card">
        <div class="card-header-row">
          <div>
            <div class="badge-row" style="margin-bottom:0.35rem;">
              <span class="section-eyebrow" style="margin:0;">Ethics, Lead Protection &amp; Privacy</span>
              ${conduct ? `<span class="badge badge-info">Updated ${escapeHtml(getArticleDateLabel(conduct))}</span>` : ''}
            </div>
            <h2>${escapeHtml(conduct?.title || 'Code of Conduct')}</h2>
          </div>
          ${conduct ? `<button type="button" id="btn-fav-conduct" class="fav-star-btn ${favConduct ? 'favorited' : ''}">${favConduct ? '★ Favorited' : '☆ Favorite Policy'}</button>` : ''}
        </div>
        <div class="formatted-md">${formatSimpleMarkdown(conduct?.content || '')}</div>
      </article>
    `;
  } else {
    bodyHtml = `
      <section class="surface-card" style="max-width:760px;">
        <span class="section-eyebrow">Protected Non-Retaliation Channel</span>
        <h2>Confidential Workplace &amp; Compliance Concern Reporting</h2>
        <p style="color:var(--text-secondary);">Report safety hazards, workplace conduct issues, CRM/pay discrepancies, or compliance concerns directly to PAG Executive HR &amp; Compliance. You may submit with your name or 100% anonymously.</p>

        <div id="concern-confirmation" class="matched-emp-box hidden"></div>

        <form id="form-concern-report" style="margin-top:1.1rem;">
          <div class="form-group">
            <label class="checkbox-label" for="concern-anon">
              <input type="checkbox" id="concern-anon" checked />
              <span><strong>Submit 100% Anonymously</strong> (Your name and employee ID will be omitted from the ticket)</span>
            </label>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label for="concern-category">Concern Category</label>
              <select id="concern-category">
                <option>Workplace Respect &amp; Conduct</option>
                <option>Payroll, Commission or Split-Deal Fairness</option>
                <option>Shop / Lot Safety Hazard</option>
                <option>Customer Disclosure / Privacy Compliance</option>
                <option>Scheduling or Management Feedback</option>
              </select>
            </div>
            <div class="form-group">
              <label for="concern-severity">Urgency</label>
              <select id="concern-severity">
                <option>Standard Review</option>
                <option>Elevated — Prompt Attention</option>
                <option>Urgent Safety / Compliance</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label for="concern-desc">Detailed Description</label>
            <textarea id="concern-desc" rows="4" required placeholder="Describe what happened, date/rooftop, and how leadership can help..."></textarea>
          </div>
          <button type="submit" id="btn-submit-concern" class="btn btn-primary">Submit Confidential Report</button>
        </form>
      </section>
    `;
  }

  stage.innerHTML = `
    <div class="sub-tabs">
      <button type="button" class="sub-tab c-tab ${state.cultureSubTab === 'announcements' ? 'active' : ''}" data-tab="announcements">Company Announcements</button>
      <button type="button" class="sub-tab c-tab ${state.cultureSubTab === 'handbook' ? 'active' : ''}" data-tab="handbook">Employee Handbook</button>
      <button type="button" class="sub-tab c-tab ${state.cultureSubTab === 'conduct' ? 'active' : ''}" data-tab="conduct">Code of Conduct</button>
      <button type="button" class="sub-tab c-tab ${state.cultureSubTab === 'concerns' ? 'active' : ''}" data-tab="concerns">Confidential Concern Reporting</button>
    </div>
    ${bodyHtml}
  `;

  stage.querySelectorAll('.c-tab').forEach((btn) => {
    btn.onclick = () => {
      state.cultureSubTab = btn.dataset.tab;
      renderCultureView(stage);
    };
  });

  const annForm = document.getElementById('form-new-announcement');
  if (annForm) {
    annForm.onsubmit = async (e) => {
      e.preventDefault();
      const res = await api('/api/culture/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('ann-title').value,
          locationScope: document.getElementById('ann-scope').value,
          body: document.getElementById('ann-body').value,
          category: 'Leadership Broadcast',
          pinned: true
        })
      });
      state.cultureData.announcements = res.announcements;
      showToast('Announcement published across Preston!');
      renderCultureView(stage);
    };
  }

  const favHbBtn = document.getElementById('btn-fav-handbook');
  if (favHbBtn && handbook) {
    favHbBtn.onclick = () => toggleFavoriteItem({
      itemType: 'handbook',
      itemId: handbook.id,
      title: handbook.title,
      category: 'Employee Handbook',
      summary: handbook.directAnswer,
      payload: handbook
    });
  }

  const favCondBtn = document.getElementById('btn-fav-conduct');
  if (favCondBtn && conduct) {
    favCondBtn.onclick = () => toggleFavoriteItem({
      itemType: 'handbook',
      itemId: conduct.id,
      title: conduct.title,
      category: 'Code of Conduct',
      summary: conduct.directAnswer,
      payload: conduct
    });
  }

  const concernForm = document.getElementById('form-concern-report');
  if (concernForm) {
    concernForm.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/culture/concerns', {
          method: 'POST',
          body: JSON.stringify({
            isAnonymous: document.getElementById('concern-anon').checked,
            category: document.getElementById('concern-category').value,
            severity: document.getElementById('concern-severity').value,
            description: document.getElementById('concern-desc').value
          })
        });
        const box = document.getElementById('concern-confirmation');
        box.innerHTML = `<strong>Confidential Report Received.</strong> Tracking Ticket: <code class="mono-text">${escapeHtml(res.report.ticketCode)}</code>. PAG HR &amp; Executive Compliance will review promptly under our non-retaliation policy.`;
        box.classList.remove('hidden');
        document.getElementById('concern-desc').value = '';
      } catch (err) {
        showToast(err.message);
      }
    };
  }
}

// =========================================================
// VIEW 3: SALES CONSULTANTS TRAINING HUB
// =========================================================
function renderSalesView(stage) {
  const modules = state.meta.modules || [];
  const completedCount = modules.filter((m) => state.moduleProgress[m.id]?.completed).length;
  const pct = modules.length ? Math.round((completedCount / modules.length) * 100) : 0;

  stage.innerHTML = `
    <section class="surface-card">
      <div class="card-header-row">
        <div>
          <span class="section-eyebrow">6 Core Sales Readiness Pillars</span>
          <h2>Sales Consultant Certification Curriculum</h2>
          <p class="stage-subtitle">Complete your checklists and verification checks across CRM, Walk-Arounds, 12-Step Deal Shadowing, F&amp;I Referrals, CSI, and Call Disclosures.</p>
        </div>
        <div style="text-align:right;">
          <strong style="font-size:1.5rem; font-family:var(--font-display);">${completedCount} / ${modules.length}</strong>
          <span style="display:block; font-size:0.8rem; color:var(--text-secondary);">${pct}% Certified</span>
        </div>
      </div>
      <div style="height:10px; background:var(--bg-surface-subtle); border-radius:999px; overflow:hidden;">
        <div style="width:${pct}%; height:100%; background:var(--brand-cobalt); transition:width 0.25s ease;"></div>
      </div>
    </section>

    <div class="grid-2">
      ${modules.map((mod) => {
        const prog = state.moduleProgress[mod.id] || { completed: false, completedSteps: [] };
        const fav = isFavorited('module', mod.id);
        return `
          <article class="surface-card" style="margin-bottom:0;">
            <div class="card-header-row">
              <div>
                <span class="badge ${prog.completed ? 'badge-ok' : 'badge-info'}">
                  ${prog.completed ? '✓ Certified' : `Target: Day ${mod.dueDay} • ${mod.estimatedMinutes} min`}
                </span>
                <h3 style="margin-top:0.45rem;">${escapeHtml(mod.title)}</h3>
              </div>
              <button type="button" class="fav-star-btn btn-fav-mod ${fav ? 'favorited' : ''}" data-id="${escapeHtml(mod.id)}">
                ${fav ? '★ Saved' : '☆ Favorite'}
              </button>
            </div>
            <p style="font-size:0.88rem; color:var(--text-secondary);">${escapeHtml(mod.summary)}</p>

            <div style="margin:0.85rem 0;">
              ${mod.checklist.map((step, idx) => {
                const checked = prog.completed || (prog.completedSteps || []).includes(idx);
                return `
                  <label class="checkbox-label" style="margin-bottom:0.45rem; font-size:0.85rem;">
                    <input type="checkbox" class="mod-step-check" data-mod="${escapeHtml(mod.id)}" data-idx="${idx}" ${checked ? 'checked' : ''} />
                    <span>${escapeHtml(step)}</span>
                  </label>
                `;
              }).join('')}
            </div>

            <div style="padding-top:0.8rem; border-top:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:0.78rem; color:var(--text-muted);">Pillar: ${escapeHtml(mod.pillar)}</span>
              <button type="button" class="btn ${prog.completed ? 'btn-secondary' : 'btn-primary'} btn-sm btn-open-quiz" data-id="${escapeHtml(mod.id)}">
                ${prog.completed ? 'Review Verification Quiz' : 'Take Verification Check'}
              </button>
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;

  stage.querySelectorAll('.mod-step-check').forEach((chk) => {
    chk.onchange = async () => {
      const modId = chk.dataset.mod;
      const boxes = [...stage.querySelectorAll(`.mod-step-check[data-mod="${modId}"]`)];
      const completedSteps = boxes.map((b, i) => (b.checked ? i : -1)).filter((i) => i >= 0);
      const alreadyDone = Boolean(state.moduleProgress[modId]?.completed);
      const res = await api('/api/sales/modules/progress', {
        method: 'POST',
        body: JSON.stringify({ moduleId: modId, completedSteps, completed: alreadyDone })
      });
      state.moduleProgress = res.moduleProgress;
    };
  });

  stage.querySelectorAll('.btn-fav-mod').forEach((btn) => {
    btn.onclick = () => {
      const mod = modules.find((m) => m.id === btn.dataset.id);
      if (!mod) return;
      toggleFavoriteItem({
        itemType: 'module',
        itemId: mod.id,
        title: mod.title,
        category: mod.pillar,
        summary: mod.summary,
        payload: mod
      });
    };
  });

  stage.querySelectorAll('.btn-open-quiz').forEach((btn) => {
    btn.onclick = () => {
      const mod = modules.find((m) => m.id === btn.dataset.id);
      if (!mod) return;
      openModal(`Certification Check: ${mod.pillar}`, `
        <p style="font-weight:600; font-size:0.98rem;">${escapeHtml(mod.quizQuestion)}</p>
        <form id="form-mod-quiz">
          ${mod.quizOptions.map((opt, idx) => `
            <label class="checkbox-label" style="padding:0.7rem; border:1px solid var(--border-subtle); border-radius:8px; margin-bottom:0.55rem;">
              <input type="radio" name="quizOpt" value="${idx}" required />
              <span>${escapeHtml(opt)}</span>
            </label>
          `).join('')}
          <div id="quiz-feedback" class="alert-banner alert-error hidden" style="margin-top:0.75rem;"></div>
          <button type="submit" class="btn btn-primary" style="margin-top:0.65rem;">Verify &amp; Mark Module Certified</button>
        </form>
      `);

      document.getElementById('form-mod-quiz').onsubmit = async (e) => {
        e.preventDefault();
        const chosen = Number(new FormData(e.target).get('quizOpt'));
        if (chosen !== mod.correctOptionIndex) {
          const fb = document.getElementById('quiz-feedback');
          fb.textContent = 'Not quite—check the Preston SOP rule and try again!';
          fb.classList.remove('hidden');
          return;
        }
        const res = await api('/api/sales/modules/progress', {
          method: 'POST',
          body: JSON.stringify({
            moduleId: mod.id,
            completedSteps: mod.checklist.map((_, i) => i),
            completed: true,
            quizScore: 100
          })
        });
        state.moduleProgress = res.moduleProgress;
        closeModal();
        showToast(`Certified in ${mod.pillar}!`);
        renderSalesView(stage);
      };
    };
  });
}

// =========================================================
// VIEW 4: AI ROLE-PLAY SIMULATIONS & COACHING
// =========================================================
function resetRoleplayConversation(scenarioId) {
  const scenarios = state.meta.scenarios || [];
  const sc = scenarios.find((s) => s.id === scenarioId) || scenarios[0];
  if (!sc) return;
  state.activeScenarioId = sc.id;
  state.rpMessages = [{ role: 'prospect', text: sc.openingProspectLine }];
  state.rpCompleted = false;
  state.rpEvaluation = null;
}

function renderRoleplayView(stage) {
  const scenarios = state.meta.scenarios || [];
  const activeSc = scenarios.find((s) => s.id === state.activeScenarioId) || scenarios[0];

  stage.innerHTML = `
    <div class="grid-2">
      <section class="surface-card" style="margin-bottom:0;">
        <span class="section-eyebrow">Choose Practice Scenario</span>
        <h2>Dealership Prospect Simulations</h2>
        <p style="font-size:0.86rem; color:var(--text-secondary);">Practice call disclosures, 1–10 Trial Closes, and trade/price objections. Coaching notes automatically sync to your profile and Manager Digest.</p>

        <div style="display:flex; flex-direction:column; gap:0.65rem; margin-top:0.9rem;">
          ${scenarios.map((sc) => `
            <div style="padding:0.9rem 1rem; border-radius:10px; border:1px solid ${sc.id === activeSc?.id ? 'var(--brand-cobalt)' : 'var(--border-subtle)'}; background:${sc.id === activeSc?.id ? 'var(--brand-cobalt-soft)' : '#fff'}; cursor:pointer;" class="rp-scenario-card" data-id="${escapeHtml(sc.id)}">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <strong style="font-size:0.92rem;">${escapeHtml(sc.title)}</strong>
                <span class="badge badge-neutral">${escapeHtml(sc.difficulty)}</span>
              </div>
              <p style="font-size:0.82rem; color:var(--text-secondary); margin:0.35rem 0 0 0;">${escapeHtml(sc.situation)}</p>
            </div>
          `).join('')}
        </div>

        ${state.coachingHistory.length ? `
          <div style="margin-top:1.4rem; padding-top:1rem; border-top:1px solid var(--border-subtle);">
            <h3>Your Recent Coaching Sessions</h3>
            ${state.coachingHistory.slice(0, 4).map((h) => `
              <div style="padding:0.65rem 0; border-bottom:1px solid var(--border-subtle); font-size:0.84rem;">
                <div style="display:flex; justify-content:space-between;">
                  <strong>${escapeHtml(h.scenarioTitle)}</strong>
                  <span class="badge ${h.overallScore >= 80 && h.disclosurePassed ? 'badge-ok' : 'badge-warn'}">Score: ${h.overallScore}/100 • ${h.disclosurePassed ? 'Disclosure Pass' : 'Disclosure Missed'}</span>
                </div>
                <div style="color:var(--text-secondary); margin-top:0.2rem;">${escapeHtml(h.managerCoachingNote)}</div>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </section>

      <section class="surface-card" style="margin-bottom:0;">
        ${activeSc ? `
          <div class="card-header-row">
            <div>
              <span class="badge badge-info">Prospect: ${escapeHtml(activeSc.prospectName)} • ${escapeHtml(activeSc.prospectVehicle)}</span>
              <h3 style="margin-top:0.4rem;">${escapeHtml(activeSc.title)}</h3>
            </div>
            <button type="button" id="btn-rp-reset" class="btn btn-secondary btn-sm">Restart</button>
          </div>

          <div class="form-helper-note">
            <strong>Coach Tip:</strong> ${escapeHtml(activeSc.rubricReminder)}
          </div>

          <div class="roleplay-chat-window" id="rp-chat-box">
            ${state.rpMessages.map((m) => `
              <div class="chat-bubble ${m.role === 'user' ? 'user' : 'prospect'}">
                <span class="chat-sender">${m.role === 'user' ? escapeHtml(state.user.name) : `Prospect (${escapeHtml(activeSc.prospectName)})`}</span>
                ${escapeHtml(m.text)}
              </div>
            `).join('')}
          </div>

          ${!state.rpCompleted ? `
            <form id="form-rp-send">
              <div class="form-group">
                <textarea id="input-rp-reply" rows="3" required placeholder="Type what you would say out loud to the customer..."></textarea>
              </div>
              <div style="display:flex; justify-content:space-between; gap:0.65rem;">
                <button type="button" id="btn-rp-finish" class="btn btn-secondary btn-sm">End &amp; Score Session Now</button>
                <button type="submit" id="btn-rp-submit" class="btn btn-primary">Send Response (Turn ${state.rpMessages.filter((m) => m.role === 'user').length + 1}/3)</button>
              </div>
            </form>
          ` : ''}

          ${state.rpEvaluation ? `
            <div class="answer-result-box" style="margin-top:1rem;">
              <div class="card-header-row">
                <h3>AI Coaching Scorecard: ${state.rpEvaluation.overallScore}/100</h3>
                <span class="badge ${state.rpEvaluation.disclosurePassed ? 'badge-ok' : 'badge-crit'}">
                  ${state.rpEvaluation.disclosurePassed ? '✓ Call Disclosure Compliant' : '✕ Missed Mandatory Disclosure'}
                </span>
              </div>
              <div class="grid-3" style="margin-bottom:0.85rem;">
                <div class="stat-tile"><span class="stat-tile-label">Opener</span><span class="stat-tile-value" style="font-size:1.25rem;">${state.rpEvaluation.openerScore}%</span></div>
                <div class="stat-tile"><span class="stat-tile-label">Objection Handling</span><span class="stat-tile-value" style="font-size:1.25rem;">${state.rpEvaluation.objectionScore}%</span></div>
                <div class="stat-tile"><span class="stat-tile-label">Overall Readiness</span><span class="stat-tile-value" style="font-size:1.25rem;">${state.rpEvaluation.overallScore}%</span></div>
              </div>
              <p style="font-size:0.87rem;"><strong>Manager Coaching Note:</strong> ${escapeHtml(state.rpEvaluation.managerCoachingNote)}</p>
              ${state.rpEvaluation.strengths?.length ? `<p style="font-size:0.84rem; color:var(--status-ok);"><strong>What Worked:</strong> ${state.rpEvaluation.strengths.map(escapeHtml).join(' • ')}</p>` : ''}
              ${state.rpEvaluation.improvements?.length ? `<p style="font-size:0.84rem; color:var(--status-warn); margin-bottom:0;"><strong>Pinpointed Next Rep Adjustments:</strong> ${state.rpEvaluation.improvements.map(escapeHtml).join(' • ')}</p>` : ''}
            </div>
          ` : ''}
        ` : ''}
      </section>
    </div>
  `;

  const chatBox = document.getElementById('rp-chat-box');
  if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;

  stage.querySelectorAll('.rp-scenario-card').forEach((el) => {
    el.onclick = () => {
      resetRoleplayConversation(el.dataset.id);
      renderRoleplayView(stage);
    };
  });

  const resetBtn = document.getElementById('btn-rp-reset');
  if (resetBtn) {
    resetBtn.onclick = () => {
      resetRoleplayConversation(state.activeScenarioId);
      renderRoleplayView(stage);
    };
  }

  const sendTurn = async (userText, completeNow) => {
    const res = await api('/api/roleplay/turn', {
      method: 'POST',
      body: JSON.stringify({
        scenarioId: state.activeScenarioId,
        messages: state.rpMessages,
        userMessage: userText,
        completeNow
      })
    });
    state.rpMessages = res.messages;
    state.rpCompleted = res.completed;
    state.rpEvaluation = res.evaluation;
    if (res.coachingHistory) state.coachingHistory = res.coachingHistory;
    if (res.completed) showToast('Coaching session saved to your profile!');
    renderRoleplayView(stage);
  };

  const rpForm = document.getElementById('form-rp-send');
  if (rpForm) {
    rpForm.onsubmit = async (e) => {
      e.preventDefault();
      const val = document.getElementById('input-rp-reply').value.trim();
      if (!val) return;
      await sendTurn(val, false);
    };
  }

  const finishBtn = document.getElementById('btn-rp-finish');
  if (finishBtn) {
    finishBtn.onclick = async () => {
      const val = document.getElementById('input-rp-reply')?.value.trim() || '';
      if (!val && state.rpMessages.filter((m) => m.role === 'user').length === 0) {
        showToast('Send at least one response before scoring.');
        return;
      }
      await sendTurn(val, true);
    };
  }
}

// =========================================================
// VIEW 5: FAVORITES PAGE
// =========================================================
function renderFavoritesView(stage) {
  const filtered = state.favorites.filter((f) => state.favFilter === 'all' || f.itemType === state.favFilter);

  stage.innerHTML = `
    <div class="sub-tabs">
      <button type="button" class="sub-tab fav-tab ${state.favFilter === 'all' ? 'active' : ''}" data-type="all">All Saved (${state.favorites.length})</button>
      <button type="button" class="sub-tab fav-tab ${state.favFilter === 'qa' ? 'active' : ''}" data-type="qa">Q&amp;A Answers</button>
      <button type="button" class="sub-tab fav-tab ${state.favFilter === 'kb_article' ? 'active' : ''}" data-type="kb_article">SOPs &amp; KB Guides</button>
      <button type="button" class="sub-tab fav-tab ${state.favFilter === 'module' ? 'active' : ''}" data-type="module">Training Modules</button>
      <button type="button" class="sub-tab fav-tab ${state.favFilter === 'handbook' ? 'active' : ''}" data-type="handbook">Handbook &amp; Conduct</button>
    </div>

    ${filtered.length === 0 ? `
      <section class="surface-card" style="text-align:center; padding:3rem 1.5rem;">
        <h3>No Favorites Saved in This Category Yet</h3>
        <p style="color:var(--text-secondary);">Click <strong>☆ Favorite</strong> on any natural-language Q&amp;A answer, Knowledge Base SOP, Employee Handbook section, or Sales Consultant module for instant 1-tap access here.</p>
        <button type="button" id="btn-go-ask" class="btn btn-primary">Explore Knowledge Base</button>
      </section>
    ` : `
      <div class="grid-2">
        ${filtered.map((f) => {
          const showFavDate = f.itemType === 'qa' || f.itemType === 'kb_article' || f.itemType === 'handbook';
          const favDateLabel = showFavDate ? getArticleDateLabel(f.payload || f) : '';
          return `
          <article class="surface-card" style="margin-bottom:0;">
            <div class="card-header-row">
              <div style="display:flex; flex-wrap:wrap; gap:0.35rem; align-items:center;">
                <span class="badge badge-info">${escapeHtml(f.category || f.itemType)}</span>
                ${showFavDate ? `<span class="badge badge-neutral">Updated ${escapeHtml(favDateLabel)}</span>` : ''}
              </div>
              <button type="button" class="fav-star-btn favorited btn-remove-fav" data-type="${escapeHtml(f.itemType)}" data-id="${escapeHtml(f.itemId)}">★ Remove</button>
            </div>
            <h3>${escapeHtml(f.title)}</h3>
            <div class="formatted-md" style="font-size:0.88rem; color:var(--text-secondary);">
              ${formatSimpleMarkdown(f.summary || '')}
            </div>
            ${f.payload?.content ? `
              <button type="button" class="btn btn-secondary btn-sm btn-expand-fav" data-fav-id="${escapeHtml(f.id)}" style="margin-top:0.65rem;">View Full Details</button>
            ` : ''}
          </article>
        `;
        }).join('')}
      </div>
    `}
  `;

  stage.querySelectorAll('.fav-tab').forEach((btn) => {
    btn.onclick = () => {
      state.favFilter = btn.dataset.type;
      renderFavoritesView(stage);
    };
  });

  const goAsk = document.getElementById('btn-go-ask');
  if (goAsk) goAsk.onclick = () => navigateToView('ask');

  stage.querySelectorAll('.btn-remove-fav').forEach((btn) => {
    btn.onclick = () => toggleFavoriteItem({
      itemType: btn.dataset.type,
      itemId: btn.dataset.id,
      title: ''
    });
  });

  stage.querySelectorAll('.btn-expand-fav').forEach((btn) => {
    btn.onclick = () => {
      const fav = state.favorites.find((x) => x.id === btn.dataset.favId);
      if (!fav) return;
      const showFavDate = fav.itemType === 'qa' || fav.itemType === 'kb_article' || fav.itemType === 'handbook';
      const dateHeader = showFavDate
        ? `<div style="margin-bottom:0.75rem;"><span class="badge badge-ok">Uploaded / Updated: ${escapeHtml(getArticleDateLabel(fav.payload || fav))}</span></div>`
        : '';
      openModal(fav.title, `${dateHeader}<div class="formatted-md">${formatSimpleMarkdown(fav.payload?.content || fav.summary)}</div>`);
    };
  });
}

// =========================================================
// VIEW 6: ACCOUNT, SYSTEM READINESS & VISIBLE CAREER PATH
// =========================================================
function renderAccountView(stage) {
  const u = state.user;
  const systems = u.systemAccess || {};
  const pathObj = state.careerPath || { trackName: 'Career Progression', stages: [] };

  stage.innerHTML = `
    <div class="grid-4" style="margin-bottom:1.35rem;">
      <div class="stat-tile">
        <span class="stat-tile-label">Dealer Location</span>
        <span class="stat-tile-value" style="font-size:1.15rem;">${escapeHtml(u.location)}</span>
        <span class="stat-tile-note">Assigned PAG Rooftop</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">Employee Number</span>
        <span class="stat-tile-value mono-text">#${escapeHtml(u.employeeNumber)}</span>
        <span class="stat-tile-note">${escapeHtml(u.jobRole)}</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">Culture Mentor / Buddy</span>
        <span class="stat-tile-value" style="font-size:1.15rem;">${escapeHtml(u.assignedMentorName || 'Assigned on Day 1')}</span>
        <span class="stat-tile-note">${escapeHtml(u.assignedMentorEmail || 'Peer Onboarding Partner')}</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">Direct Supervisor</span>
        <span class="stat-tile-value" style="font-size:1.15rem;">${escapeHtml(u.supervisorName || 'Store Manager')}</span>
        <span class="stat-tile-note">Start Date: ${escapeHtml(u.startDate || 'Active')}</span>
      </div>
    </div>

    <div class="grid-2">
      <section class="surface-card">
        <span class="section-eyebrow">Readiness &amp; Provisioned Logins</span>
        <h2>Dealership System Access</h2>
        <p style="font-size:0.86rem; color:var(--text-secondary);">Automatically provisioned during onboarding alongside your emailed Day 1 Welcome Packet.</p>

        <div style="display:flex; flex-direction:column; gap:0.7rem; margin-top:0.9rem;">
          ${Object.entries(systems).map(([key, sys]) => `
            <div style="padding:0.85rem 1rem; border:1px solid var(--border-subtle); border-radius:8px; display:flex; justify-content:space-between; align-items:center;">
              <div>
                <strong style="display:block; font-size:0.9rem;">${escapeHtml(sys.label || key.toUpperCase())}</strong>
                <span style="font-size:0.79rem; color:var(--text-muted);">${escapeHtml(sys.username || sys.extension || 'SSO Linked')}</span>
              </div>
              <span class="badge badge-ok">${escapeHtml(sys.status || 'Provisioned')}</span>
            </div>
          `).join('')}
        </div>

        <div style="margin-top:1.35rem; padding-top:1rem; border-top:1px solid var(--border-subtle);">
          <h3>Onboarding Profile Summary</h3>
          <p style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:0.35rem;">
            <strong>Email:</strong> ${escapeHtml(u.email)} • <strong>Phone (2FA):</strong> ${escapeHtml(u.phone || 'Not set')}
          </p>
          <p style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:0.35rem;">
            <strong>Prior Automotive Sales:</strong> ${u.soldCarsBefore ? `Yes — ${escapeHtml(u.soldWhere || 'Previous Dealership')}` : 'No prior car sales'}
            ${u.soldAtPrestonBefore ? ' <span class="badge badge-info">Returning Preston Alumni</span>' : ''}
          </p>
          <p style="font-size:0.86rem; color:var(--text-secondary); margin-bottom:0;">
            <strong>Earned Certifications:</strong> ${(u.metrics?.certifications || []).length ? u.metrics.certifications.map((c) => `<span class="badge badge-ok" style="margin-right:0.3rem;">${escapeHtml(c)}</span>`).join('') : 'In progress during onboarding'}
          </p>
        </div>
      </section>

      <section class="surface-card">
        <span class="section-eyebrow">Post-Day 90 Retention &amp; Growth</span>
        <h2>Visible Career Path: ${escapeHtml(pathObj.trackName)}</h2>
        <p style="font-size:0.86rem; color:var(--text-secondary);">${escapeHtml(pathObj.overview || '')}</p>

        <div class="career-stage-list">
          ${(pathObj.stages || []).map((st, idx) => `
            <div class="career-stage-item ${idx === 0 ? 'current-stage' : ''}">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <strong>Level ${st.level}: ${escapeHtml(st.role)}</strong>
                <span class="badge ${idx === 0 ? 'badge-info' : 'badge-neutral'}">${escapeHtml(st.timeline)}</span>
              </div>
              <ul style="margin:0.45rem 0; padding-left:1.15rem; font-size:0.83rem; color:var(--text-secondary);">
                ${st.criteria.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
              </ul>
              <span style="font-size:0.78rem; color:var(--status-ok); font-weight:600;">Compensation Tier: ${escapeHtml(st.compensationNote)}</span>
            </div>
          `).join('')}
        </div>
      </section>
    </div>

    <div class="grid-2">
      <section class="surface-card">
        <h3>Scheduled 1-on-1s &amp; Retention Milestones</h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Milestone</th><th>Target Date</th><th>Manager</th><th>Status</th></tr>
            </thead>
            <tbody>
              ${state.checkIns.map((ci) => `
                <tr>
                  <td><strong>${escapeHtml(ci.milestoneLabel)}</strong></td>
                  <td class="mono-text">${escapeHtml(ci.dueDate)}</td>
                  <td>${escapeHtml(ci.managerName)}</td>
                  <td><span class="badge ${ci.status === 'completed' ? 'badge-ok' : ci.status === 'overdue' ? 'badge-crit' : 'badge-neutral'}">${escapeHtml(ci.status)}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="surface-card">
        <h3>Two-Factor Phone Security &amp; Password</h3>
        <form id="form-account-security">
          <div class="form-group">
            <label for="acc-phone">SMS 2FA Mobile Phone Number</label>
            <input type="tel" id="acc-phone" value="${escapeHtml(u.phone)}" placeholder="(302) 555-0199" />
          </div>
          <div class="form-group">
            <label class="checkbox-label" for="acc-2fa">
              <input type="checkbox" id="acc-2fa" ${u.twoFactorEnabled ? 'checked' : ''} />
              <span><strong>Require SMS 2-Factor Verification at Sign-In</strong> (Recommended)</span>
            </label>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label for="acc-curr-pw">Current Password (only if changing)</label>
              <input type="password" id="acc-curr-pw" placeholder="Current password" />
            </div>
            <div class="form-group">
              <label for="acc-new-pw">New Password</label>
              <input type="password" id="acc-new-pw" placeholder="Min. 8 characters" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Save Security Settings</button>
        </form>
      </section>
    </div>
  `;

  document.getElementById('form-account-security').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/account/preferences', {
        method: 'POST',
        body: JSON.stringify({
          phone: document.getElementById('acc-phone').value,
          twoFactorEnabled: document.getElementById('acc-2fa').checked,
          currentPassword: document.getElementById('acc-curr-pw').value,
          newPassword: document.getElementById('acc-new-pw').value
        })
      });
      state.user = res.user;
      document.getElementById('acc-curr-pw').value = '';
      document.getElementById('acc-new-pw').value = '';
      showToast('Account security settings updated!');
    } catch (err) {
      showToast(err.message);
    }
  };
}

// =========================================================
// VIEW 7: MANAGER WORKFLOW AUTOMATION & POST-DAY 90 RETENTION
// =========================================================
function renderManagerView(stage) {
  const hub = state.managerHub;
  if (!hub) {
    stage.innerHTML = '<div class="surface-card">Loading Manager Workflow Automation...</div>';
    return;
  }

  const isAdmin = state.user?.roleType === 'admin';
  const dirUsers = state.adminOverview?.users;
  const dirUserIds = Array.isArray(dirUsers) ? new Set(dirUsers.map((u) => u.id)) : null;
  const inDirectory = (uid) => !dirUserIds || (uid && dirUserIds.has(uid));

  const pendingKb = (hub.pendingKbApprovals || []).filter(
    (req) => !req.submittedByUserId || inDirectory(req.submittedByUserId)
  );
  const coachingDigest = (hub.coachingDigest || []).filter((item) => inDirectory(item.userId));
  const stayInterviewPrompts = (hub.stayInterviewPrompts || []).filter((si) => inDirectory(si.userId));
  const pendingWelcomePrompts = (hub.pendingWelcomePrompts || []).filter((p) => inDirectory(p.userId));
  const anniversaryTriggers = (hub.anniversaryTriggers || []).filter((an) => inDirectory(an.userId));
  const checkIns = (hub.checkIns || []).filter((ci) => inDirectory(ci.userId));

  state.pendingKbApprovalCount = pendingKb.length;
  updateNavBadges();

  const kbApprovalsTopSection = pendingKb.length > 0
    ? `
      <section class="surface-card" id="kb-approval-requests-panel" style="background:hsl(38, 95%, 97%); border-color:hsl(36, 85%, 70%);">
        <div class="card-header-row">
          <div>
            <span class="badge badge-warn">Admin Notification • ${pendingKb.length} Pending Knowledge Base Approval${pendingKb.length > 1 ? 's' : ''}</span>
            <h2 style="margin-top:0.45rem;">Knowledge Base Approval Requests</h2>
            <p class="stage-subtitle">Submitted by non-admin team members on the Ask KB page. Approving immediately publishes the entry to all Preston users.</p>
          </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:0.85rem;">
          ${pendingKb.map((req) => `
            <article style="background:#ffffff; border:1px solid var(--border-subtle); border-radius:10px; padding:1.05rem 1.15rem;">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:1rem; flex-wrap:wrap;">
                <div>
                  <div style="display:flex; flex-wrap:wrap; gap:0.4rem; align-items:center;">
                    ${renderCategoryBadges(req, 'badge-info')}
                    <span class="badge badge-neutral">Uploaded ${escapeHtml(getArticleDateLabel(req))}</span>
                    <span style="font-size:0.8rem; color:var(--text-muted);">
                      Submitted by <strong>${escapeHtml(req.submittedByName || 'Team Member')}</strong> (${escapeHtml(req.submittedByRole || 'Employee')} • ${escapeHtml(req.submittedByLocation || 'PAG')})
                    </span>
                  </div>
                  <h3 style="margin-top:0.4rem; margin-bottom:0.3rem;">${escapeHtml(req.title)}</h3>
                </div>
                <div style="display:flex; gap:0.5rem; align-items:center;">
                  ${isAdmin ? `
                    <button type="button" class="btn btn-secondary btn-sm btn-review-kb" data-id="${escapeHtml(req.id)}" data-action="reject">Decline</button>
                    <button type="button" class="btn btn-primary btn-sm btn-review-kb" data-id="${escapeHtml(req.id)}" data-action="approve">Approve &amp; Publish</button>
                  ` : `<span class="badge badge-warn">Awaiting Admin Approval</span>`}
                </div>
              </div>
              <p style="font-size:0.89rem; color:var(--text-primary); margin:0.35rem 0;"><strong>Direct Answer:</strong> ${escapeHtml(req.directAnswer)}</p>
              ${req.content && req.content !== req.directAnswer ? `
                <div style="font-size:0.84rem; color:var(--text-secondary); background:var(--bg-surface-subtle); padding:0.65rem 0.85rem; border-radius:8px; margin-top:0.45rem;">
                  ${formatSimpleMarkdown(req.content)}
                </div>
              ` : ''}
            </article>
          `).join('')}
        </div>
      </section>
    `
    : `
      <section class="surface-card" id="kb-approval-requests-panel" style="padding:1rem 1.35rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem;">
          <div>
            <span class="section-eyebrow" style="margin-bottom:0.15rem;">Admin Approval Queue</span>
            <h3 style="margin:0;">Knowledge Base Approval Requests</h3>
            <p class="stage-subtitle">When non-admin team members add info on the Ask KB page, approval requests appear right here above Weekly Coaching Digests.</p>
          </div>
          <span class="badge badge-ok">0 Pending Requests</span>
        </div>
      </section>
    `;

  stage.innerHTML = `
    ${kbApprovalsTopSection}

    <div class="grid-4" style="margin-bottom:1.35rem;">
      <div class="stat-tile">
        <span class="stat-tile-label">Weekly Coaching Digest</span>
        <span class="stat-tile-value">${coachingDigest.length}</span>
        <span class="stat-tile-note">New hires needing targeted coaching</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">Day 60–90 Stay Interviews</span>
        <span class="stat-tile-value">${stayInterviewPrompts.length}</span>
        <span class="stat-tile-note">Guided retention conversations due</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">Welcome Email Prompts</span>
        <span class="stat-tile-value">${pendingWelcomePrompts.length}</span>
        <span class="stat-tile-note">Awaiting personal manager note</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">6-Mo &amp; 1-Yr Anniversaries</span>
        <span class="stat-tile-value">${anniversaryTriggers.length}</span>
        <span class="stat-tile-note">Ready for team celebration</span>
      </div>
    </div>

    ${pendingWelcomePrompts.length ? `
      <section class="surface-card">
        <span class="section-eyebrow">Human Connection Automation</span>
        <h2>Send Personal Manager Welcome Email</h2>
        <div class="grid-2">
          ${pendingWelcomePrompts.map((p) => `
            <div style="padding:1rem; border:1px solid var(--border-subtle); border-radius:10px; display:flex; justify-content:space-between; align-items:center; gap:1rem;">
              <div>
                <strong>${escapeHtml(p.employeeName)}</strong> <span class="badge badge-info">${escapeHtml(p.jobRole)}</span>
                <div style="font-size:0.83rem; color:var(--text-secondary);">${escapeHtml(p.location)} • Buddy: ${escapeHtml(p.assignedMentorName)}</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm btn-send-mgr-welcome" data-uid="${escapeHtml(p.userId)}" data-name="${escapeHtml(p.employeeName)}">Send Personal Welcome</button>
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}

    <div class="grid-2">
      <section class="surface-card">
        <span class="section-eyebrow">Zero-Spreadsheet Coaching Queue</span>
        <h2>Weekly Coaching Digests</h2>
        <p style="font-size:0.85rem; color:var(--text-secondary);">Automatically surfaces overdue modules, missed call disclosures, weak openers, and attendance drift for active directory employees.</p>

        <div style="display:flex; flex-direction:column; gap:0.85rem; margin-top:0.9rem;">
          ${coachingDigest.length === 0 ? '<p style="font-size:0.86rem; color:var(--text-muted);">No active directory employees currently flagged for coaching interventions.</p>' : coachingDigest.map((item) => `
            <div style="padding:1rem; border:1px solid var(--border-subtle); border-radius:10px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.45rem;">
                <div>
                  <strong>${escapeHtml(item.employeeName)}</strong> <span class="mono-text" style="font-size:0.78rem; color:var(--text-muted);">#${escapeHtml(item.employeeNumber)}</span>
                  <div style="font-size:0.8rem; color:var(--text-secondary);">${escapeHtml(item.location)} • Day ${item.tenureDays} • Mentor: ${escapeHtml(item.assignedMentorName)}</div>
                </div>
              </div>
              ${item.moments.map((m) => `
                <div style="margin-top:0.45rem; padding:0.55rem 0.75rem; border-radius:6px; background:${m.severity === 'critical' ? 'var(--status-crit-bg)' : 'var(--status-warn-bg)'}; font-size:0.83rem;">
                  <strong>${escapeHtml(m.headline)}:</strong> ${escapeHtml(m.detail)}
                </div>
              `).join('')}
            </div>
          `).join('')}
        </div>
      </section>

      <section class="surface-card">
        <span class="section-eyebrow">Post-Day 90 Retention Lever</span>
        <h2>Guided Stay Interviews (Days 60–90) &amp; Anniversaries</h2>

        <h3 style="margin-top:0.75rem;">Due Stay Interviews</h3>
        ${stayInterviewPrompts.length === 0 ? '<p style="font-size:0.86rem; color:var(--text-muted);">All 60–90 day stay interviews are up to date.</p>' : stayInterviewPrompts.map((si) => `
          <div style="padding:0.9rem; border:1px solid var(--border-subtle); border-radius:8px; margin-bottom:0.65rem; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <strong>${escapeHtml(si.employeeName)}</strong> <span class="badge ${si.status === 'overdue' ? 'badge-crit' : 'badge-warn'}">Day ${si.tenureDays}</span>
              <div style="font-size:0.81rem; color:var(--text-secondary);">${escapeHtml(si.location)} • Due ${escapeHtml(si.dueDate)}</div>
            </div>
            <button type="button" class="btn btn-primary btn-sm btn-launch-stay" data-cid="${escapeHtml(si.checkInId)}" data-name="${escapeHtml(si.employeeName)}">Conduct Stay Interview</button>
          </div>
        `).join('')}

        <h3 style="margin-top:1.25rem;">6-Month &amp; 1-Year Team Recognition Triggers</h3>
        ${anniversaryTriggers.length === 0 ? '<p style="font-size:0.86rem; color:var(--text-muted);">No upcoming 6-month or 1-year anniversaries in the current window.</p>' : anniversaryTriggers.map((an) => `
          <div style="padding:0.9rem; border:1px solid var(--border-subtle); border-radius:8px; margin-bottom:0.65rem; display:flex; justify-content:space-between; align-items:center;">
            <div>
              <strong>${escapeHtml(an.employeeName)}</strong> <span class="badge badge-ok">${escapeHtml(an.milestone)}</span>
              <div style="font-size:0.81rem; color:var(--text-secondary);">${escapeHtml(an.location)} • ${(an.certifications || []).join(', ') || an.jobRole}</div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm btn-celebrate-anniv" data-uid="${escapeHtml(an.userId)}" data-ms="${escapeHtml(an.milestone)}" data-name="${escapeHtml(an.employeeName)}">Broadcast Recognition</button>
          </div>
        `).join('')}
      </section>
    </div>

    <section class="surface-card">
      <h2>Automated Milestone Check-In Tracker (Week 1 • Days 30, 60, 90, 180, 365)</h2>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>Employee</th><th>Location</th><th>Milestone</th><th>Due Date</th><th>Manager</th><th>Status</th><th>Action</th></tr>
          </thead>
          <tbody>
            ${checkIns.length === 0 ? '<tr><td colspan="7" style="color:var(--text-muted);">No active directory employee check-ins scheduled.</td></tr>' : checkIns.slice(0, 24).map((ci) => `
              <tr>
                <td><strong>${escapeHtml(ci.employeeName)}</strong></td>
                <td>${escapeHtml(ci.location)}</td>
                <td>${escapeHtml(ci.milestoneLabel)}</td>
                <td class="mono-text">${escapeHtml(ci.dueDate)}</td>
                <td>${escapeHtml(ci.managerName)}</td>
                <td>
                  <span class="badge ${ci.status === 'completed' ? 'badge-ok' : ci.status === 'overdue' ? 'badge-crit' : 'badge-neutral'}">
                    ${ci.gmFlagged ? 'GM Flagged • Overdue' : escapeHtml(ci.status)}
                  </span>
                </td>
                <td>
                  ${ci.status !== 'completed' ? `<button type="button" class="btn btn-secondary btn-sm btn-complete-ci" data-cid="${escapeHtml(ci.id)}" data-label="${escapeHtml(ci.milestoneLabel)}" data-emp="${escapeHtml(ci.employeeName)}">Log 1-on-1</button>` : '<span style="font-size:0.8rem; color:var(--text-muted);">Documented</span>'}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  stage.querySelectorAll('.btn-review-kb').forEach((btn) => {
    btn.onclick = async () => {
      const action = btn.dataset.action;
      btn.disabled = true;
      try {
        const res = await api(`/api/kb/submissions/${encodeURIComponent(btn.dataset.id)}/review`, {
          method: 'POST',
          body: JSON.stringify({ action })
        });
        state.managerHub = res.hub || state.managerHub;
        if (res.articles) state.articles = res.articles;
        state.pendingKbApprovalCount = res.pendingKbApprovalCount ?? 0;
        updateNavBadges();
        showToast(action === 'approve'
          ? 'Knowledge Base entry approved & visible to all users immediately!'
          : 'Knowledge Base submission declined.');
        renderManagerView(stage);
      } catch (err) {
        btn.disabled = false;
        showToast(err.message, 'error');
      }
    };
  });

  stage.querySelectorAll('.btn-send-mgr-welcome').forEach((btn) => {
    btn.onclick = async () => {
      const res = await api('/api/manager/send-welcome', {
        method: 'POST',
        body: JSON.stringify({ userId: btn.dataset.uid })
      });
      state.managerHub = res.hub;
      showToast(`Personal welcome email sent to ${btn.dataset.name}!`);
      renderManagerView(stage);
    };
  });

  stage.querySelectorAll('.btn-celebrate-anniv').forEach((btn) => {
    btn.onclick = async () => {
      await api('/api/manager/recognize-anniversary', {
        method: 'POST',
        body: JSON.stringify({ userId: btn.dataset.uid, milestone: btn.dataset.ms })
      });
      showToast(`Published ${btn.dataset.ms} recognition for ${btn.dataset.name}!`);
    };
  });

  stage.querySelectorAll('.btn-launch-stay').forEach((btn) => {
    btn.onclick = () => {
      openModal(`Guided Stay Interview (60–90 Day): ${btn.dataset.name}`, `
        <p style="font-size:0.88rem; color:var(--text-secondary);">Uncover scheduling friction, pay/commission questions, or role confusion while they are still fixable.</p>
        <form id="form-stay-interview">
          <div class="form-group">
            <label>1. Scheduling &amp; Work-Life Balance Check ("How is your current shift/bell-to-bell schedule working for you?")</label>
            <input type="text" id="si-sched" required placeholder="e.g. Needs alternating Wednesday afternoon for childcare pickup" />
          </div>
          <div class="form-group">
            <label>2. Pay Plan &amp; Commission Voucher Clarity ("Do you feel 100% clear on front gross, We Owes, and volume bonuses?")</label>
            <input type="text" id="si-pay" required placeholder="e.g. Reviewed 25% front gross, $200 mini, and CSI tier bonus" />
          </div>
          <div class="form-group">
            <label>3. Role, Desk &amp; CRM Support ("Where are you hitting friction with AutoFi, CRM, or lead routing?")</label>
            <input type="text" id="si-role" required placeholder="e.g. Wants extra practice on VinSolutions desktop transfers" />
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>Assessed Retention Risk</label>
              <select id="si-risk"><option>Low</option><option>Moderate</option><option>High — Immediate Follow-Up</option></select>
            </div>
            <div class="form-group">
              <label>Manager Action Commitment</label>
              <input type="text" id="si-action" required placeholder="e.g. Adjusted Tuesday/Thursday shift &amp; enrolled in OEM cert" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary">Save Documented Stay Interview</button>
        </form>
      `);

      document.getElementById('form-stay-interview').onsubmit = async (e) => {
        e.preventDefault();
        state.managerHub = await api('/api/manager/check-ins/complete', {
          method: 'POST',
          body: JSON.stringify({
            checkInId: btn.dataset.cid,
            notes: document.getElementById('si-action').value,
            stayInterview: {
              schedulingFriction: document.getElementById('si-sched').value,
              payClarity: document.getElementById('si-pay').value,
              roleClarity: document.getElementById('si-role').value,
              retentionRisk: document.getElementById('si-risk').value,
              actionPlan: document.getElementById('si-action').value
            }
          })
        });
        closeModal();
        showToast('Stay interview documented!');
        renderManagerView(stage);
      };
    };
  });

  stage.querySelectorAll('.btn-complete-ci').forEach((btn) => {
    btn.onclick = () => {
      openModal(`Document 1-on-1 Check-In: ${btn.dataset.emp}`, `
        <p><strong>${escapeHtml(btn.dataset.label)}</strong></p>
        <form id="form-ci-doc">
          <div class="form-group">
            <label>Coaching Summary &amp; Next-30-Day Commitments</label>
            <textarea id="ci-notes" rows="4" required placeholder="Document wins, ramp pace, CRM review, and agreed goals..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary">Mark Check-In Completed</button>
        </form>
      `);
      document.getElementById('form-ci-doc').onsubmit = async (e) => {
        e.preventDefault();
        state.managerHub = await api('/api/manager/check-ins/complete', {
          method: 'POST',
          body: JSON.stringify({ checkInId: btn.dataset.cid, notes: document.getElementById('ci-notes').value })
        });
        closeModal();
        showToast('Milestone check-in documented!');
        renderManagerView(stage);
      };
    };
  });
}

// =========================================================
// VIEW 8: PREDICTIVE WORKFORCE ANALYTICS
// =========================================================
function renderAnalyticsView(stage) {
  const an = state.analytics;
  if (!an) {
    stage.innerHTML = '<div class="surface-card">Computing Predictive Workforce Analytics...</div>';
    return;
  }

  stage.innerHTML = `
    <div class="grid-4" style="margin-bottom:1.35rem;">
      <div class="stat-tile">
        <span class="stat-tile-label">PAG 90-Day Retention</span>
        <span class="stat-tile-value">${an.summary.group90DayRetentionPct}%</span>
        <span class="stat-tile-note">vs. 72.4% Industry Avg (27.6% Pre-90d Exit)</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">GM Checkpoint Flags</span>
        <span class="stat-tile-value" style="color:var(--status-crit);">${an.summary.gmCheckpointEscalationsCount}</span>
        <span class="stat-tile-note">Missing 30- or 60-day check-ins</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">Ramp Velocity Alerts</span>
        <span class="stat-tile-value" style="color:var(--status-warn);">${an.summary.rampAlertsCount}</span>
        <span class="stat-tile-note">Behind store/role 1st-sale or billed-hr pace</span>
      </div>
      <div class="stat-tile">
        <span class="stat-tile-label">Absence &amp; Training Drift</span>
        <span class="stat-tile-value">${an.summary.driftAlertsCount}</span>
        <span class="stat-tile-note">Call-off/swap clusters + module drop</span>
      </div>
    </div>

    <div class="grid-2">
      <section class="surface-card">
        <span class="section-eyebrow">1. Checkpoint Completion</span>
        <h2>General Manager Escalations (Missing 30/60-Day Check-Ins)</h2>
        ${an.checkpointEscalations.length === 0 ? '<p style="color:var(--status-ok);">Zero overdue 30- or 60-day check-ins across all stores.</p>' : an.checkpointEscalations.map((e) => `
          <div style="padding:0.9rem; border:1px solid hsl(348,65%,84%); background:var(--status-crit-bg); border-radius:8px; margin-bottom:0.65rem;">
            <div style="display:flex; justify-content:space-between;">
              <strong>${escapeHtml(e.employeeName)} (#${escapeHtml(e.employeeNumber)})</strong>
              <span class="badge badge-crit">Escalated to GM: ${escapeHtml(e.generalManager)}</span>
            </div>
            <div style="font-size:0.83rem; margin-top:0.3rem;">
              ${escapeHtml(e.location)} • Direct Manager: <strong>${escapeHtml(e.directManager)}</strong> • Day ${e.tenureDays}<br/>
              Missing: ${escapeHtml(e.missingMilestones.join(', '))} (Due ${escapeHtml(e.dueDate)})
            </div>
          </div>
        `).join('')}
      </section>

      <section class="surface-card">
        <span class="section-eyebrow">2. Ramp Velocity vs. Store &amp; Role Cohort</span>
        <h2>Time-to-First-Sale &amp; Billed-Hour Pace</h2>
        ${an.rampVelocityAlerts.map((r) => `
          <div style="padding:0.9rem; border:1px solid var(--border-subtle); border-radius:8px; margin-bottom:0.65rem;">
            <div style="display:flex; justify-content:space-between;">
              <strong>${escapeHtml(r.employeeName)} — ${escapeHtml(r.jobRole)}</strong>
              <span class="badge badge-warn">${escapeHtml(r.metricLabel)}</span>
            </div>
            <div style="font-size:0.83rem; color:var(--text-secondary); margin-top:0.25rem;">
              ${escapeHtml(r.location)} (Mgr: ${escapeHtml(r.directManager)})<br/>
              ${escapeHtml(r.detail)}
            </div>
          </div>
        `).join('')}
      </section>
    </div>

    <div class="grid-2">
      <section class="surface-card">
        <span class="section-eyebrow">3. Absence &amp; Training Drift</span>
        <h2>Call-Off, Shift Swap &amp; Module Velocity Clusters</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Employee</th><th>Location</th><th>Call-Offs (30d)</th><th>Shift Swaps</th><th>Training Velocity</th></tr>
            </thead>
            <tbody>
              ${an.absenceDriftAlerts.map((d) => `
                <tr>
                  <td><strong>${escapeHtml(d.employeeName)}</strong></td>
                  <td>${escapeHtml(d.location)}</td>
                  <td><span class="badge ${d.callOffsLast30d >= 2 ? 'badge-crit' : 'badge-neutral'}">${d.callOffsLast30d}</span></td>
                  <td>${d.shiftSwapsLast30d}</td>
                  <td class="mono-text" style="color:var(--status-crit);">${d.trainingVelocityDelta}% (${d.trainingCompletionPct}% done)</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>

      <section class="surface-card">
        <span class="section-eyebrow">4. Manager-Level Rollups</span>
        <h2>Retention &amp; Pre-Day-90 Exits by Direct Manager</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Direct Manager</th><th>Primary Rooftop</th><th>Retention</th><th>Pre-90d Exits</th><th>High-Risk Active</th><th>Status</th></tr>
            </thead>
            <tbody>
              ${an.managerRollups.map((m) => `
                <tr>
                  <td><strong>${escapeHtml(m.managerName)}</strong></td>
                  <td>${escapeHtml(m.primaryLocation)}</td>
                  <td><strong>${m.retentionRatePct}%</strong></td>
                  <td>${m.exitedBeforeDay90}</td>
                  <td>${m.highRiskActiveCount}</td>
                  <td><span class="badge ${m.coachingPriority.includes('Target') ? 'badge-crit' : 'badge-ok'}">${escapeHtml(m.coachingPriority)}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <section class="surface-card">
      <div class="card-header-row">
        <div>
          <h2>Unified HR, Timekeeping &amp; DMS/Dealertrack Risk Matrix</h2>
          <p class="stage-subtitle">Import CSV telemetry from Dealertrack, CDK Payroll, or Timekeeping to refresh predictive risk scores.</p>
        </div>
        <div style="display:flex; gap:0.55rem;">
          <button type="button" id="btn-open-csv-import" class="btn btn-secondary btn-sm">Import HR / DMS CSV</button>
          <button type="button" id="btn-export-csv" class="btn btn-primary btn-sm">Export Risk CSV</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>Emp #</th><th>Name</th><th>Location</th><th>Manager</th><th>Tenure</th><th>Training</th><th>Turnover Risk</th><th>Key Signals</th></tr>
          </thead>
          <tbody>
            ${an.employeeRiskRows.map((r) => `
              <tr>
                <td class="mono-text">#${escapeHtml(r.employeeNumber)}</td>
                <td><strong>${escapeHtml(r.name)}</strong></td>
                <td>${escapeHtml(r.location)}</td>
                <td>${escapeHtml(r.directManager)}</td>
                <td>Day ${r.tenureDays}</td>
                <td>${r.trainingCompletionPct}%</td>
                <td><span class="badge ${r.riskBand === 'Critical' ? 'badge-crit' : r.riskBand === 'High' ? 'badge-warn' : 'badge-ok'}">${r.riskScore}/100 (${r.riskBand})</span></td>
                <td style="font-size:0.81rem; color:var(--text-secondary);">${escapeHtml(r.riskSignals.join(' • ') || 'On pace & engaged')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;

  document.getElementById('btn-export-csv').onclick = async () => {
    try {
      let blob;
      if (state.apiMode === 'standalone') {
        const csvText = await buildStandaloneAnalyticsCsv(state.token);
        blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
      } else {
        const targetUrl = state.backendApiBase
          ? `${state.backendApiBase}/api/analytics/export.csv`
          : './api/analytics/export.csv';
        const resp = await fetch(targetUrl, {
          headers: { Authorization: `Bearer ${state.token}` }
        });
        blob = await resp.blob();
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'preston_workforce_analytics.csv';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Downloaded preston_workforce_analytics.csv');
    } catch (err) {
      showToast(err.message);
    }
  };

  document.getElementById('btn-open-csv-import').onclick = () => {
    openModal('Import Unified HR, Timekeeping & Dealertrack DMS CSV', `
      <p style="font-size:0.86rem; color:var(--text-secondary);">Paste CSV rows with columns: <code class="mono-text">employeeNumber,name,email,location,jobRole,supervisorName,timeToFirstSaleDays,monthlyUnits,callOffsLast30d,shiftSwapsLast30d,trainingVelocityDelta</code></p>
      <form id="form-csv-import">
        <div class="form-group">
          <textarea id="csv-import-text" rows="6" class="mono-input" style="font-size:0.8rem;">employeeNumber,name,email,location,jobRole,supervisorName,timeToFirstSaleDays,monthlyUnits,callOffsLast30d,shiftSwapsLast30d,trainingVelocityDelta
9215,Samira Patel,spatel@prestonmotor.com,Preston Hyundai of Millsboro,Sales Consultant,Theresa Whalen,6,14,0,0,15</textarea>
        </div>
        <button type="submit" class="btn btn-primary">Ingest Workforce Telemetry</button>
      </form>
    `);
    document.getElementById('form-csv-import').onsubmit = async (e) => {
      e.preventDefault();
      const res = await api('/api/analytics/import', {
        method: 'POST',
        body: JSON.stringify({ csvText: document.getElementById('csv-import-text').value })
      });
      state.analytics = res.analytics;
      closeModal();
      showToast(`Processed ${res.importSummary.totalProcessed} workforce record(s)!`);
      renderAnalyticsView(stage);
    };
  };
}

// =========================================================
// VIEW 9: ADMINISTRATOR BACK-END PORTAL
// =========================================================
function renderAdminView(stage) {
  const adm = state.adminOverview;
  if (!adm) {
    stage.innerHTML = '<div class="surface-card">Loading Admin Back-End...</div>';
    return;
  }

  const mentorCandidates = (
    Array.isArray(adm.mentorCandidates) && adm.mentorCandidates.length > 0
      ? adm.mentorCandidates
      : (adm.users || []).filter((u) => !u.metrics?.exited)
  );

  let subHtml = '';

  if (state.adminSubTab === 'users') {
    subHtml = `
      <div class="grid-2">
        <section class="surface-card">
          <span class="section-eyebrow">New Hire Pre-Registration</span>
          <h2>Enter New User Information</h2>
          <p style="font-size:0.85rem; color:var(--text-secondary);">Once saved here, the employee selects <strong>"I am a New Employee"</strong> on the login screen, enters their Email + Employee Number, and sets their password.</p>
          <form id="form-admin-add-user" style="margin-top:0.9rem;">
            <div class="form-row-2">
              <div class="form-group">
                <label>Full Name *</label>
                <input type="text" id="au-name" required placeholder="e.g. Jordan Brooks" />
              </div>
              <div class="form-group">
                <label>Employee Number *</label>
                <input type="text" id="au-empno" required placeholder="e.g. 9250" />
              </div>
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label>Email Address *</label>
                <input type="email" id="au-email" required placeholder="jordan.brooks@prestonmotor.com" />
              </div>
              <div class="form-group">
                <label>Phone Number (for SMS 2FA)</label>
                <input type="tel" id="au-phone" placeholder="(302) 555-0188" />
              </div>
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label>Assigned Mentor *</label>
                <select id="au-mentor-id" required>
                  ${mentorCandidates.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)} (#${escapeHtml(m.employeeNumber)} • ${escapeHtml(m.jobRole || m.location)})</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label>Dealer Location</label>
                <select id="au-location">
                  ${state.meta.locations.map((l) => `<option value="${escapeHtml(l.name)}">${escapeHtml(l.name)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label>Role</label>
                <select id="au-role">
                  ${state.meta.roles.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label>Direct Supervisor</label>
                <input type="text" id="au-sup" value="Theresa Whalen" />
              </div>
            </div>
            <button type="submit" class="btn btn-primary">Register &amp; Email Web App Link</button>
          </form>
          <div id="latest-reg-email-callout" class="matched-emp-box hidden" style="margin-top:0.9rem;"></div>
        </section>

        <section class="surface-card">
          <span class="section-eyebrow">Admin Delegation</span>
          <h2>Invite Another Administrator by Email</h2>
          <p style="font-size:0.85rem; color:var(--text-secondary);">Sends an invitation email with a unique activation link so the invited leader can create their own Admin account.</p>

          <form id="form-admin-invite-send" style="margin-top:0.9rem;">
            <div class="form-group">
              <label>New Admin Email Address</label>
              <input type="email" id="inv-admin-email" required placeholder="leader@prestonmotor.com" />
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Send Admin Invite Email</button>
          </form>

          <div id="latest-invite-callout" class="matched-emp-box hidden" style="margin-top:0.9rem;"></div>

          <h3 style="margin-top:1.35rem;">Issued Admin Invitations</h3>
          ${adm.invites.length === 0 ? '<p style="font-size:0.84rem; color:var(--text-muted);">No additional admin invites sent yet.</p>' : `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Email</th><th>Invite Code</th><th>Status</th></tr></thead>
                <tbody>
                  ${adm.invites.map((i) => `
                    <tr>
                      <td>${escapeHtml(i.email)}</td>
                      <td class="mono-text">${escapeHtml(i.inviteToken)}</td>
                      <td><span class="badge ${i.status === 'accepted' ? 'badge-ok' : 'badge-info'}">${escapeHtml(i.status)}</span></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </section>
      </div>

      <section class="surface-card">
        <h2>Employee &amp; Admin Directory — Search History &amp; AI Coaching Inspector</h2>
        <p class="stage-subtitle" style="margin-bottom:0.95rem;">Click <strong>Inspect</strong> on any user to view their Name, Email, Assigned Mentor, Employee Number, every Knowledge Base search query, and AI Role-Play coaching feedback—or click <strong>Resend Welcome</strong> to resend their Welcome Email &amp; Web App link.</p>
        <div id="directory-resend-callout" class="matched-emp-box hidden" style="margin-bottom:1rem;"></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Emp #</th>
                <th>Name &amp; Email</th>
                <th>Assigned Mentor</th>
                <th>Location &amp; Role</th>
                <th>Status</th>
                <th>KB Searches</th>
                <th>AI Coaching</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${adm.users.map((u) => `
                <tr>
                  <td class="mono-text"><strong>#${escapeHtml(u.employeeNumber)}</strong></td>
                  <td>
                    <strong>${escapeHtml(u.name)}</strong>
                    <div style="font-size:0.79rem; color:var(--text-secondary);">${escapeHtml(u.email)}</div>
                  </td>
                  <td>${escapeHtml(u.assignedMentorName || '—')}</td>
                  <td>
                    <div>${escapeHtml(u.location)}</div>
                    <span style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(u.jobRole)} (${escapeHtml(u.roleType)})</span>
                  </td>
                  <td><span class="badge ${u.status === 'active' ? 'badge-ok' : 'badge-warn'}">${u.status === 'active' ? 'Active' : 'Pending Claim'}</span></td>
                  <td><strong>${u.searchCount}</strong> ${u.lastSearchQuery ? `<div style="font-size:0.75rem; color:var(--text-muted); max-width:170px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">"${escapeHtml(u.lastSearchQuery)}"</div>` : ''}</td>
                  <td>
                    ${u.coachingSessionCount ? `<span class="badge ${u.missedDisclosuresCount > 0 ? 'badge-crit' : 'badge-ok'}">${u.avgCoachingScore}% avg (${u.coachingSessionCount})</span>` : '<span style="color:var(--text-muted); font-size:0.8rem;">0 reps</span>'}
                  </td>
                  <td>
                    <div style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
                      <button type="button" class="btn btn-secondary btn-sm btn-inspect-user" data-uid="${escapeHtml(u.id)}">Inspect</button>
                      <button type="button" class="btn btn-secondary btn-sm btn-resend-welcome" data-uid="${escapeHtml(u.id)}" data-name="${escapeHtml(u.name)}" data-email="${escapeHtml(u.email)}" data-empno="${escapeHtml(u.employeeNumber)}">Resend Welcome</button>
                      ${u.id !== state.user?.id ? `
                        <button type="button" class="btn btn-danger-outline btn-sm btn-delete-user" data-uid="${escapeHtml(u.id)}" data-name="${escapeHtml(u.name)}" data-empno="${escapeHtml(u.employeeNumber)}">Delete</button>
                      ` : ''}
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  } else if (state.adminSubTab === 'kb_concerns') {
    subHtml = `
      <div class="grid-2">
        <section class="surface-card">
          <h2>Add Article to Knowledge Base</h2>
          <form id="form-admin-kb">
            <div class="form-row-2">
              <div class="form-group"><label>Article Title *</label><input type="text" id="akb-title" required placeholder="e.g. SOP: Evening KeyTrak & Lot Lockup" /></div>
              <div class="form-group"><label>Search Tags (comma-separated)</label><input type="text" id="akb-tags" placeholder="keytrak, keys, lockup" /></div>
            </div>
            <div class="form-group">
              <label>Categories * <span style="font-weight:400; color:var(--text-secondary);">(Choose one or more)</span></label>
              ${renderMultiCategoryPickerHtml('akb-categories', ['CRM & Systems'])}
            </div>
            <div class="form-group"><label>Direct Natural-Language Answer *</label><textarea id="akb-direct" rows="3" required></textarea></div>
            <div class="form-group"><label>Full Markdown Guide</label><textarea id="akb-content" rows="4"></textarea></div>
            <button type="submit" class="btn btn-primary btn-sm">Publish to Knowledge Base</button>
          </form>
        </section>

        <section class="surface-card">
          <h2>Confidential Concern Reports Queue</h2>
          ${adm.concernReports.length === 0 ? '<p style="color:var(--text-muted);">No confidential concern reports filed.</p>' : adm.concernReports.map((c) => `
            <div style="padding:0.9rem; border:1px solid var(--border-subtle); border-radius:8px; margin-bottom:0.75rem;">
              <div style="display:flex; justify-content:space-between;">
                <strong class="mono-text">${escapeHtml(c.ticketCode)} — ${escapeHtml(c.category)}</strong>
                <span class="badge ${c.status === 'resolved' ? 'badge-ok' : 'badge-warn'}">${escapeHtml(c.status)}</span>
              </div>
              <div style="font-size:0.8rem; color:var(--text-muted); margin:0.2rem 0;">Reporter: ${escapeHtml(c.reporterName)} • ${escapeHtml(c.location)} • ${escapeHtml(c.severity)}</div>
              <p style="font-size:0.86rem; margin:0.4rem 0;">${escapeHtml(c.description)}</p>
            </div>
          `).join('')}
        </section>
      </div>
    `;
  } else {
    subHtml = `
      <div class="grid-2">
        <section class="surface-card">
          <h2>Live SMS (Twilio), Email &amp; Gemini AI Gateway Settings</h2>
          <p style="font-size:0.85rem; color:var(--text-secondary);">Out of the box, all 2FA SMS codes, Registration Emails, Admin Invites, and Welcome Packets log to the Outbox immediately. Add live keys anytime to switch to carrier SMS and live email delivery.</p>
          <form id="form-admin-gateways">
            <div class="form-row-2">
              <div class="form-group"><label>Twilio Account SID</label><input type="text" id="gw-tw-sid" placeholder="ACxxxxxxxxxxxxxxxx" /></div>
              <div class="form-group"><label>Twilio Auth Token</label><input type="password" id="gw-tw-tok" placeholder="••••••••••••" /></div>
            </div>
            <div class="form-row-2">
              <div class="form-group"><label>Twilio From Phone</label><input type="tel" id="gw-tw-from" value="${escapeHtml(adm.gatewaySettings.twilioFromNumber)}" placeholder="+13025550100" /></div>
              <div class="form-group"><label>Resend Email API Key / Webhook (Optional)</label><input type="password" id="gw-resend" placeholder="re_xxxxxxxxxxxx" /></div>
            </div>
            <div class="form-row-2">
              <div class="form-group"><label>Email Webhook URL (Optional — CORS-friendly)</label><input type="url" id="gw-email-webhook" placeholder="https://hooks.example.com/email" /></div>
              <div class="form-group"><label>Public Web App URL</label><input type="url" id="gw-public-url" value="${escapeHtml(adm.gatewaySettings.publicWebAppUrl || getWebAppBaseUrl())}" /></div>
            </div>
            <div class="form-group"><label>Google Gemini API Key (Optional — upgrades NL Q&amp;A &amp; Role-Play to gemini-2.5-flash)</label><input type="password" id="gw-gemini" placeholder="AIzaSy..." /></div>
            <button type="submit" class="btn btn-primary btn-sm">Save Gateway Credentials</button>
          </form>

          <hr style="margin:1.25rem 0; border:none; border-top:1px solid var(--border-subtle);" />
          <h3>Hosting Mode &amp; Workspace Portability</h3>
          <p style="font-size:0.82rem; color:var(--text-secondary); margin:0.3rem 0 0.75rem 0;">
            Active Engine: <strong>${state.apiMode === 'standalone' ? 'GitHub Pages Standalone Engine (Browser Storage)' : 'Connected Live Node.js Backend Server'}</strong>
          </p>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:0.85rem;">
            <button type="button" id="btn-export-workspace-json" class="btn btn-secondary btn-sm">Export Workspace JSON</button>
            <button type="button" id="btn-import-workspace-json" class="btn btn-secondary btn-sm">Import Workspace JSON</button>
          </div>
          <form id="form-connect-backend-url" style="display:flex; gap:0.5rem; align-items:flex-end; flex-wrap:wrap;">
            <div class="form-group" style="margin:0; flex:1; min-width:210px;">
              <label>Optional Remote Backend API URL (Leave blank for GitHub Standalone)</label>
              <input type="url" id="custom-backend-url-input" value="${escapeHtml(state.backendApiBase)}" placeholder="https://api.prestonmotor.com" />
            </div>
            <button type="submit" class="btn btn-secondary btn-sm">Apply API Endpoint</button>
          </form>
        </section>

        <section class="surface-card">
          <h2>Communications Outbox Log (2FA SMS, Invites &amp; Welcome Packets)</h2>
          <div style="max-height:540px; overflow-y:auto; display:flex; flex-direction:column; gap:0.65rem;">
            ${adm.outbox.length === 0 ? '<p style="color:var(--text-muted); font-size:0.85rem;">No outbox messages recorded yet.</p>' : adm.outbox.map((m) => `
              <div style="padding:0.8rem; border:1px solid var(--border-subtle); border-radius:8px; font-size:0.82rem;">
                <div style="display:flex; justify-content:space-between;">
                  <strong>[${escapeHtml(m.channel.toUpperCase())}] To: ${escapeHtml(m.recipient)}</strong>
                  <span class="badge badge-neutral">${escapeHtml(m.category)}</span>
                </div>
                ${m.subject ? `<div style="font-weight:600; margin-top:0.2rem;">${escapeHtml(m.subject)}</div>` : ''}
                <pre style="white-space:pre-wrap; font-family:var(--font-sans); margin:0.35rem 0 0 0; color:var(--text-secondary);">${escapeHtml(m.body.slice(0, 360))}${m.body.length > 360 ? '...' : ''}</pre>
              </div>
            `).join('')}
          </div>
        </section>
      </div>
    `;
  }

  stage.innerHTML = `
    <div class="sub-tabs">
      <button type="button" class="sub-tab adm-tab ${state.adminSubTab === 'users' ? 'active' : ''}" data-tab="users">Users, Mentors, Searches &amp; Admin Invites</button>
      <button type="button" class="sub-tab adm-tab ${state.adminSubTab === 'kb_concerns' ? 'active' : ''}" data-tab="kb_concerns">Knowledge Base Editor &amp; Confidential Concerns</button>
      <button type="button" class="sub-tab adm-tab ${state.adminSubTab === 'outbox' ? 'active' : ''}" data-tab="outbox">SMS / Email Outbox &amp; Gateways</button>
    </div>
    ${subHtml}
  `;

  stage.querySelectorAll('.adm-tab').forEach((btn) => {
    btn.onclick = () => {
      state.adminSubTab = btn.dataset.tab;
      renderAdminView(stage);
    };
  });

  const addUserForm = document.getElementById('form-admin-add-user');
  if (addUserForm) {
    addUserForm.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const selectedMentorId = document.getElementById('au-mentor-id').value;
        const selectedMentor = mentorCandidates.find((m) => m.id === selectedMentorId) || mentorCandidates[0];
        const baseWebUrl = getWebAppBaseUrl();
        const res = await api('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('au-name').value,
            employeeNumber: document.getElementById('au-empno').value,
            email: document.getElementById('au-email').value,
            phone: document.getElementById('au-phone').value,
            assignedMentorUserId: selectedMentor?.id || '',
            assignedMentorName: selectedMentor?.name || '',
            assignedMentorEmail: selectedMentor?.email || '',
            location: document.getElementById('au-location').value,
            jobRole: document.getElementById('au-role').value,
            supervisorName: document.getElementById('au-sup').value,
            webAppUrl: baseWebUrl
          })
        });
        state.adminOverview.users = res.users;
        if (res.mentorCandidates) state.adminOverview.mentorCandidates = res.mentorCandidates;
        if (res.outbox) state.adminOverview.outbox = res.outbox;
        renderAdminView(stage);
        const regCallout = document.getElementById('latest-reg-email-callout');
        if (regCallout) {
          const finalLink = res.activationUrl || res.webAppUrl || baseWebUrl;
          const fallbackMailto = res.mailtoUrl || `mailto:${encodeURIComponent(res.user.email)}?subject=${encodeURIComponent(`Welcome to Preston Automotive Group! Your Onboarding Web App Link & Employee #${res.user.employeeNumber}`)}&body=${encodeURIComponent(`Hello ${res.user.name},\n\nActivate your Preston Automotive Onboarding account here:\n${finalLink}\n\n• Registered Email: ${res.user.email}\n• Employee Number: ${res.user.employeeNumber}\n• Assigned Mentor: ${res.user.assignedMentorName}`)}`;
          regCallout.innerHTML =
            `<strong>Registration Email Prepared &amp; Logged for ${escapeHtml(res.user.email)}!</strong><br/>` +
            `Employee Number: <code class="mono-text">#${escapeHtml(res.user.employeeNumber)}</code><br/>` +
            `Web App Activation Link: <code class="mono-text" style="word-break:break-all;">${escapeHtml(finalLink)}</code>` +
            `<div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.65rem;">` +
            `<button type="button" id="btn-copy-reg-link" class="btn btn-secondary btn-sm">Copy Activation Link</button>` +
            `<a href="${escapeHtml(fallbackMailto)}" class="btn btn-primary btn-sm" style="text-decoration:none;">Send via Email App</a>` +
            `</div>`;
          regCallout.classList.remove('hidden');
          const copyBtn = document.getElementById('btn-copy-reg-link');
          if (copyBtn) {
            copyBtn.onclick = async () => {
              await navigator.clipboard?.writeText(finalLink).catch(() => {});
              showToast('Copied employee activation link to clipboard!');
            };
          }
        }
        showToast(`Emailed Web App link & Employee #${res.user.employeeNumber} to ${res.user.email}!`);
      } catch (err) {
        showToast(err.message);
      }
    };
  }

  const inviteForm = document.getElementById('form-admin-invite-send');
  if (inviteForm) {
    inviteForm.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/admin/invites', {
          method: 'POST',
          body: JSON.stringify({
            email: document.getElementById('inv-admin-email').value,
            webAppUrl: getWebAppBaseUrl()
          })
        });
        state.adminOverview.invites = res.invites;
        state.adminOverview.outbox = res.outbox;
        renderAdminView(stage);
        const callout = document.getElementById('latest-invite-callout');
        const invMailto = res.mailtoUrl || `mailto:${encodeURIComponent(res.invite.email)}?subject=${encodeURIComponent('Preston Automotive Onboarding: Admin Account Invitation')}&body=${encodeURIComponent(`Invite Code: ${res.invite.inviteToken}\nActivation Link: ${res.inviteUrl}`)}`;
        callout.innerHTML =
          `<strong>Admin Invite Prepared for ${escapeHtml(res.invite.email)}!</strong><br/>` +
          `Invite Code: <code class="mono-text">${escapeHtml(res.invite.inviteToken)}</code><br/>` +
          `Activation Link: <code class="mono-text" style="word-break:break-all;">${escapeHtml(res.inviteUrl)}</code>` +
          `<div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.65rem;">` +
          `<button type="button" id="btn-copy-inv-link" class="btn btn-secondary btn-sm">Copy Invite Link</button>` +
          `<a href="${escapeHtml(invMailto)}" class="btn btn-primary btn-sm" style="text-decoration:none;">Send via Email App</a>` +
          `</div>`;
        callout.classList.remove('hidden');
        const copyInv = document.getElementById('btn-copy-inv-link');
        if (copyInv) {
          copyInv.onclick = async () => {
            await navigator.clipboard?.writeText(res.inviteUrl).catch(() => {});
            showToast('Copied Admin Invite link to clipboard!');
          };
        }
      } catch (err) {
        showToast(err.message);
      }
    };
  }

  function openDeleteUserConfirmation({ userId, name, empNo }) {
    openModal(`Delete Employee: ${name}`, `
      <div style="padding:0.95rem 1rem; background:var(--status-crit-bg); border:1px solid hsl(0, 68%, 82%); border-radius:8px; margin-bottom:1.1rem; font-size:0.89rem;">
        <strong>Permanent Action:</strong> Are you sure you want to delete <strong>${escapeHtml(name)}</strong> (<code class="mono-text">#${escapeHtml(empNo)}</code>)?
        <div style="margin-top:0.4rem; color:var(--text-secondary);">
          This immediately revokes their login access and removes their onboarding check-ins, search logs, and coaching records.
        </div>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:0.6rem;">
        <button type="button" id="btn-cancel-delete-emp" class="btn btn-secondary">Cancel</button>
        <button type="button" id="btn-confirm-delete-emp" class="btn btn-danger">Delete Employee</button>
      </div>
    `);

    document.getElementById('btn-cancel-delete-emp').onclick = () => closeModal();
    document.getElementById('btn-confirm-delete-emp').onclick = async (ev) => {
      ev.currentTarget.disabled = true;
      try {
        const res = await api(`/api/admin/users/${encodeURIComponent(userId)}`, {
          method: 'DELETE'
        });
        state.adminOverview.users = res.users;
        if (res.mentorCandidates) state.adminOverview.mentorCandidates = res.mentorCandidates;
        if (res.managerHub) state.managerHub = res.managerHub;
        if (res.analytics) state.analytics = res.analytics;
        if (res.pendingKbApprovalCount !== undefined) {
          state.pendingKbApprovalCount = res.pendingKbApprovalCount;
          updateNavBadges();
        }
        closeModal();
        showToast(`Deleted ${name} (#${empNo}).`);
        renderAdminView(stage);
      } catch (err) {
        ev.currentTarget.disabled = false;
        showToast(err.message, 'error');
      }
    };
  }

  async function resendWelcomeEmailForUser({ userId, triggerBtn = null, closeInspectorFirst = false }) {
    if (triggerBtn) triggerBtn.disabled = true;
    try {
      const baseWebUrl = getWebAppBaseUrl();
      const res = await api(`/api/admin/users/${encodeURIComponent(userId)}/resend-welcome`, {
        method: 'POST',
        body: JSON.stringify({ webAppUrl: baseWebUrl })
      });
      if (res.outbox) state.adminOverview.outbox = res.outbox;
      if (closeInspectorFirst) closeModal();

      const finalLink = res.activationUrl || res.webAppUrl || baseWebUrl;
      const mailtoLink = res.mailtoUrl || `mailto:${encodeURIComponent(res.user.email)}?subject=${encodeURIComponent(res.emailSubject || 'Welcome to Preston Automotive Group!')}&body=${encodeURIComponent(res.emailBody || '')}`;

      const dirCallout = document.getElementById('directory-resend-callout');
      if (dirCallout) {
        dirCallout.innerHTML =
          `<strong>Welcome Email Resent to ${escapeHtml(res.user.name)} (${escapeHtml(res.user.email)})!</strong><br/>` +
          `Employee Number: <code class="mono-text">#${escapeHtml(res.user.employeeNumber)}</code> • Subject: <em>${escapeHtml(res.emailSubject)}</em><br/>` +
          `Web App Link: <code class="mono-text" style="word-break:break-all;">${escapeHtml(finalLink)}</code>` +
          `<div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-top:0.65rem;">` +
          `<button type="button" id="btn-copy-resent-link" class="btn btn-secondary btn-sm">Copy Web App Link</button>` +
          `<a href="${escapeHtml(mailtoLink)}" class="btn btn-primary btn-sm" style="text-decoration:none;">Send via Email App</a>` +
          `<button type="button" id="btn-preview-resent-email" class="btn btn-secondary btn-sm">Preview Sent Email</button>` +
          `</div>`;
        dirCallout.classList.remove('hidden');

        const copyBtn = document.getElementById('btn-copy-resent-link');
        if (copyBtn) {
          copyBtn.onclick = async () => {
            await navigator.clipboard?.writeText(finalLink).catch(() => {});
            showToast('Copied Web App link to clipboard!');
          };
        }
        const previewBtn = document.getElementById('btn-preview-resent-email');
        if (previewBtn) {
          previewBtn.onclick = () => {
            openModal(`Welcome Email Sent to ${res.user.name}`, `
              <div style="font-size:0.86rem; margin-bottom:0.75rem;">
                <div><strong>To:</strong> ${escapeHtml(res.user.email)}</div>
                <div><strong>Subject:</strong> ${escapeHtml(res.emailSubject)}</div>
              </div>
              <pre style="white-space:pre-wrap; font-family:var(--font-sans); font-size:0.84rem; line-height:1.5; padding:0.9rem; background:var(--bg-surface-subtle); border:1px solid var(--border-subtle); border-radius:8px; max-height:360px; overflow-y:auto;">${escapeHtml(res.emailBody)}</pre>
            `);
          };
        }
      }

      showToast(`Resent Welcome Email to ${res.user.email} (#${res.user.employeeNumber})!`);
    } catch (err) {
      showToast(err.message);
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  stage.querySelectorAll('.btn-resend-welcome').forEach((btn) => {
    btn.onclick = () => {
      resendWelcomeEmailForUser({ userId: btn.dataset.uid, triggerBtn: btn });
    };
  });

  stage.querySelectorAll('.btn-delete-user').forEach((btn) => {
    btn.onclick = () => {
      openDeleteUserConfirmation({
        userId: btn.dataset.uid,
        name: btn.dataset.name,
        empNo: btn.dataset.empno
      });
    };
  });

  stage.querySelectorAll('.btn-inspect-user').forEach((btn) => {
    btn.onclick = async () => {
      const detail = await api(`/api/admin/users/${encodeURIComponent(btn.dataset.uid)}`);
      const u = detail.user;
      const inspectorMentors = mentorCandidates.filter((m) => m.id !== u.id);
      openModal(`Admin Employee Inspector: ${u.name}`, `
        <div class="grid-2" style="margin-bottom:1rem;">
          <div style="padding:0.85rem; background:var(--bg-surface-subtle); border-radius:8px; font-size:0.86rem;">
            <div><strong>Name:</strong> ${escapeHtml(u.name)}</div>
            <div><strong>Email:</strong> ${escapeHtml(u.email)}</div>
            <div><strong>Employee Number:</strong> <code class="mono-text">#${escapeHtml(u.employeeNumber)}</code></div>
            <div><strong>Assigned Mentor:</strong> ${escapeHtml(u.assignedMentorName || 'Unassigned')}</div>
          </div>
          <div style="padding:0.85rem; background:var(--bg-surface-subtle); border-radius:8px; font-size:0.86rem;">
            <div><strong>Location:</strong> ${escapeHtml(u.location)}</div>
            <div><strong>Role:</strong> ${escapeHtml(u.jobRole)}</div>
            <div><strong>Supervisor:</strong> ${escapeHtml(u.supervisorName)}</div>
            <div><strong>Sold Cars Before:</strong> ${u.soldCarsBefore ? `Yes (${escapeHtml(u.soldWhere)})` : 'No'} ${u.soldAtPrestonBefore ? '• <strong>PAG Alumni</strong>' : ''}</div>
          </div>
        </div>

        <form id="form-admin-update-mentor" style="display:flex; gap:0.55rem; align-items:flex-end; margin-bottom:1.2rem; flex-wrap:wrap;">
          <div class="form-group" style="margin:0; flex:1; min-width:190px;">
            <label>Update Assigned Mentor</label>
            <select id="edit-mentor-id">
              ${inspectorMentors.map((m) => `<option value="${escapeHtml(m.id)}" ${m.name === u.assignedMentorName ? 'selected' : ''}>${escapeHtml(m.name)} (#${escapeHtml(m.employeeNumber)} • ${escapeHtml(m.jobRole || m.location)})</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="margin:0; flex:1; min-width:170px;">
            <label>Award OEM / ASE Certification</label>
            <input type="text" id="edit-add-cert" placeholder="e.g. Ford Master Certified" />
          </div>
          <button type="submit" class="btn btn-secondary btn-sm">Update Record</button>
          <button type="button" id="btn-modal-resend-welcome" class="btn btn-secondary btn-sm">Resend Welcome Email</button>
          ${u.id !== state.user?.id ? `
            <button type="button" id="btn-modal-delete-emp" class="btn btn-danger-outline btn-sm">Delete Employee</button>
          ` : ''}
        </form>

        <h3>Natural-Language Knowledge Base Searches (${detail.searches.length})</h3>
        ${detail.searches.length === 0 ? '<p style="font-size:0.85rem; color:var(--text-muted);">No Knowledge Base searches recorded for this user yet.</p>' : `
          <div class="table-wrap" style="margin-bottom:1.25rem;">
            <table class="data-table">
              <thead><tr><th>Question Searched</th><th>Matched Source</th><th>Timestamp</th></tr></thead>
              <tbody>
                ${detail.searches.map((s) => `
                  <tr>
                    <td><strong>"${escapeHtml(s.query)}"</strong></td>
                    <td>${escapeHtml(s.matchedTitle)}</td>
                    <td style="font-size:0.78rem; color:var(--text-muted);">${new Date(s.createdAt).toLocaleString()}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}

        <h3>AI Coaching Sessions &amp; Pinpointed Feedback (${detail.coachingSessions.length})</h3>
        ${detail.coachingSessions.length === 0 ? '<p style="font-size:0.85rem; color:var(--text-muted);">No AI Role-Play coaching sessions completed yet.</p>' : detail.coachingSessions.map((cs) => `
          <div style="padding:0.9rem; border:1px solid var(--border-subtle); border-radius:8px; margin-bottom:0.75rem;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>${escapeHtml(cs.scenarioTitle)}</strong>
              <span class="badge ${cs.overallScore >= 80 && cs.disclosurePassed ? 'badge-ok' : 'badge-crit'}">
                Overall ${cs.overallScore}/100 • Opener ${cs.openerScore}/100 • ${cs.disclosurePassed ? 'Disclosure Pass' : 'Missed Disclosure'}
              </span>
            </div>
            <p style="font-size:0.85rem; margin:0.4rem 0;"><strong>Coaching Feedback:</strong> ${escapeHtml(cs.managerCoachingNote)}</p>
            ${cs.improvements?.length ? `<div style="font-size:0.81rem; color:var(--status-warn);">Action Items: ${cs.improvements.map(escapeHtml).join(' • ')}</div>` : ''}
          </div>
        `).join('')}
      `);

      const modalResendBtn = document.getElementById('btn-modal-resend-welcome');
      if (modalResendBtn) {
        modalResendBtn.onclick = () => {
          resendWelcomeEmailForUser({
            userId: u.id,
            triggerBtn: modalResendBtn,
            closeInspectorFirst: true
          });
        };
      }

      const modalDeleteBtn = document.getElementById('btn-modal-delete-emp');
      if (modalDeleteBtn) {
        modalDeleteBtn.onclick = () => {
          openDeleteUserConfirmation({
            userId: u.id,
            name: u.name,
            empNo: u.employeeNumber
          });
        };
      }

      document.getElementById('form-admin-update-mentor').onsubmit = async (ev) => {
        ev.preventDefault();
        const chosenMentorId = document.getElementById('edit-mentor-id').value;
        const chosenMentor = inspectorMentors.find((m) => m.id === chosenMentorId);
        await api(`/api/admin/users/${encodeURIComponent(u.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            assignedMentorName: chosenMentor?.name || u.assignedMentorName,
            assignedMentorEmail: chosenMentor?.email || u.assignedMentorEmail,
            addCertification: document.getElementById('edit-add-cert').value.trim()
          })
        });
        state.adminOverview = await api('/api/admin/overview');
        closeModal();
        showToast('Updated employee mentor & certifications!');
        renderAdminView(stage);
      };
    };
  });

  const kbForm = document.getElementById('form-admin-kb');
  if (kbForm) {
    wireMultiCategoryPicker(kbForm, 'akb-categories');
    kbForm.onsubmit = async (e) => {
      e.preventDefault();
      const selectedCategories = readSelectedCategories(kbForm, 'akb-categories');
      if (selectedCategories.length === 0) {
        showToast('Please select at least one category.');
        return;
      }
      const res = await api('/api/admin/kb', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('akb-title').value,
          categories: selectedCategories,
          category: selectedCategories.join(' • '),
          tags: document.getElementById('akb-tags').value,
          directAnswer: document.getElementById('akb-direct').value,
          content: document.getElementById('akb-content').value
        })
      });
      state.articles = res.articles;
      renderAdminView(stage);
      showToast('Added new Knowledge Base guide!');
    };
  }

  const gwForm = document.getElementById('form-admin-gateways');
  if (gwForm) {
    gwForm.onsubmit = async (e) => {
      e.preventDefault();
      const payload = {};
      const sid = document.getElementById('gw-tw-sid').value.trim();
      const tok = document.getElementById('gw-tw-tok').value.trim();
      const from = document.getElementById('gw-tw-from').value.trim();
      const resend = document.getElementById('gw-resend').value.trim();
      const webhook = document.getElementById('gw-email-webhook')?.value.trim() || '';
      const pubUrl = document.getElementById('gw-public-url')?.value.trim() || '';
      const gem = document.getElementById('gw-gemini').value.trim();
      if (sid) payload.twilio_account_sid = sid;
      if (tok) payload.twilio_auth_token = tok;
      if (from) payload.twilio_from_number = from;
      if (resend) payload.resend_api_key = resend;
      if (webhook) payload.email_webhook_url = webhook;
      if (pubUrl) payload.public_web_app_url = pubUrl;
      if (gem) payload.gemini_api_key = gem;
      await api('/api/admin/settings', { method: 'POST', body: JSON.stringify(payload) });
      showToast('Gateway settings saved!');
    };
  }

  const exportWsBtn = document.getElementById('btn-export-workspace-json');
  if (exportWsBtn) {
    exportWsBtn.onclick = async () => {
      const jsonText = await exportStandaloneWorkspaceJson();
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `preston_onboarding_workspace_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Downloaded Workspace JSON backup!');
    };
  }

  const importWsBtn = document.getElementById('btn-import-workspace-json');
  if (importWsBtn) {
    importWsBtn.onclick = () => {
      openModal('Import Preston Onboarding Workspace JSON', `
        <p style="font-size:0.86rem; color:var(--text-secondary);">Paste an exported <code class="mono-text">.json</code> workspace backup to restore users, KB entries, check-ins, and outbox logs in this browser.</p>
        <form id="form-import-ws-json">
          <div class="form-group">
            <textarea id="ws-import-textarea" rows="7" class="mono-input" required placeholder="{ &quot;version&quot;: 1, &quot;users&quot;: [...] }"></textarea>
          </div>
          <button type="submit" class="btn btn-primary">Restore Workspace Data</button>
        </form>
      `);
      document.getElementById('form-import-ws-json').onsubmit = async (ev) => {
        ev.preventDefault();
        try {
          await importStandaloneWorkspaceJson(document.getElementById('ws-import-textarea').value);
          closeModal();
          showToast('Workspace restored! Reloading session...');
          await bootstrapSession();
        } catch (err) {
          showToast(err.message);
        }
      };
    };
  }

  const backendConnectForm = document.getElementById('form-connect-backend-url');
  if (backendConnectForm) {
    backendConnectForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const val = (document.getElementById('custom-backend-url-input').value || '').trim().replace(/\/+$/, '');
      if (val) {
        localStorage.setItem('pag_backend_api_url', val);
      } else {
        localStorage.removeItem('pag_backend_api_url');
      }
      state.backendApiBase = val;
      state.apiMode = '';
      apiModeDetectPromise = null;
      showToast(val ? `Connecting to backend ${val}...` : 'Using GitHub Pages Standalone Engine.');
      await bootstrapSession();
    };
  }
}

// =========================================================
// WIRE STATIC DOM LISTENERS ON LOAD
// =========================================================
document.addEventListener('DOMContentLoaded', () => {
  // Auth mode tabs
  document.querySelectorAll('.auth-tab').forEach((btn) => {
    btn.onclick = () => switchAuthTab(btn.dataset.mode);
  });

  // First-Time Admin Workspace Setup (GitHub Pages Zero-Secret Bootstrap)
  const bootAdminForm = document.getElementById('form-admin-bootstrap');
  if (bootAdminForm) {
    bootAdminForm.onsubmit = async (e) => {
      e.preventDefault();
      setAuthError('');
      const pw = document.getElementById('boot-admin-password').value;
      const pw2 = document.getElementById('boot-admin-confirm').value;
      if (pw !== pw2) {
        setAuthError('Passwords do not match.');
        return;
      }
      try {
        const res = await api('/api/auth/bootstrap-admin', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('boot-admin-name').value,
            employeeNumber: document.getElementById('boot-admin-empno').value,
            email: document.getElementById('boot-admin-email').value,
            phone: document.getElementById('boot-admin-phone').value,
            password: pw
          })
        });
        showToast('Administrator workspace initialized!');
        await enterAuthenticatedSession(res.token);
      } catch (err) {
        setAuthError(err.message);
      }
    };
  }

  // Sign-In Form
  document.getElementById('form-login').onsubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('login-email').value,
          password: document.getElementById('login-password').value
        })
      });
      if (res.requires2fa) {
        show2faPrompt(res);
      } else if (res.token) {
        await enterAuthenticatedSession(res.token);
      }
    } catch (err) {
      setAuthError(err.message);
    }
  };

  // Forgot Password Flow
  document.getElementById('btn-forgot-password').onclick = () => {
    const currentLoginEmail = document.getElementById('login-email').value.trim();
    if (currentLoginEmail) {
      document.getElementById('forgot-email-input').value = currentLoginEmail;
    }
    switchAuthTab('forgot-request');
    document.getElementById('forgot-email-input').focus();
  };

  document.getElementById('btn-forgot-cancel').onclick = () => switchAuthTab('login');
  document.getElementById('btn-forgot-back-step1').onclick = () => switchAuthTab('forgot-request');

  document.getElementById('form-forgot-request').onsubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await api('/api/auth/password-reset/request', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('forgot-email-input').value
        })
      });
      state.pendingResetChallengeId = res.challengeId;
      switchAuthTab('forgot-confirm');
      document.getElementById('forgot-destination-text').textContent =
        `We sent a 6-digit recovery code to ${res.maskedPhone || 'your phone'} and ${res.email}.`;
      const preview = document.getElementById('forgot-outbox-preview');
      if (res.outboxVerificationCode) {
        preview.innerHTML = `
          <span><strong>Instant Outbox Recovery Code:</strong> <code class="mono-text">${escapeHtml(res.outboxVerificationCode)}</code></span>
          <button type="button" id="btn-autofill-reset-otp" class="btn btn-secondary btn-sm">Use Code</button>
        `;
        preview.classList.remove('hidden');
        document.getElementById('btn-autofill-reset-otp').onclick = () => {
          document.getElementById('forgot-code-input').value = res.outboxVerificationCode;
        };
      } else {
        preview.classList.add('hidden');
      }
      document.getElementById('forgot-code-input').value = '';
      document.getElementById('forgot-new-password').value = '';
      document.getElementById('forgot-confirm-password').value = '';
      document.getElementById('forgot-code-input').focus();
    } catch (err) {
      setAuthError(err.message);
    }
  };

  document.getElementById('form-forgot-confirm').onsubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    const pw1 = document.getElementById('forgot-new-password').value;
    const pw2 = document.getElementById('forgot-confirm-password').value;
    if (pw1 !== pw2) {
      setAuthError('New passwords do not match.');
      return;
    }
    try {
      const res = await api('/api/auth/password-reset/confirm', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: state.pendingResetChallengeId,
          code: document.getElementById('forgot-code-input').value,
          newPassword: pw1
        })
      });
      showToast('Password updated! You are now signed in.');
      await enterAuthenticatedSession(res.token);
    } catch (err) {
      setAuthError(err.message);
    }
  };

  // New Employee Step 1: Verify Email + Emp #
  document.getElementById('form-new-emp-verify').onsubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await api('/api/auth/new-employee/verify', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('claim-email').value,
          employeeNumber: document.getElementById('claim-emp-no').value
        })
      });
      state.matchedClaimEmployee = res.matchedEmployee;
      document.getElementById('matched-emp-summary').innerHTML =
        `<strong>Matched Record:</strong> ${escapeHtml(res.matchedEmployee.name)} (#${escapeHtml(res.matchedEmployee.employeeNumber)})<br/>` +
        `Assigned Mentor: ${escapeHtml(res.matchedEmployee.assignedMentorName)} • ${escapeHtml(res.matchedEmployee.location)}`;
      document.getElementById('activate-phone').value = res.matchedEmployee.phone || '';
      document.getElementById('form-new-emp-verify').classList.add('hidden');
      document.getElementById('form-new-emp-activate').classList.remove('hidden');
    } catch (err) {
      setAuthError(err.message);
    }
  };

  // New Employee Step 2: Create Password & Trigger Phone 2FA
  document.getElementById('form-new-emp-activate').onsubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    const pw = document.getElementById('activate-password').value;
    const pw2 = document.getElementById('activate-password-confirm').value;
    if (pw !== pw2) {
      setAuthError('Passwords do not match.');
      return;
    }
    try {
      const res = await api('/api/auth/new-employee/activate', {
        method: 'POST',
        body: JSON.stringify({
          email: state.matchedClaimEmployee.email,
          employeeNumber: state.matchedClaimEmployee.employeeNumber,
          phone: document.getElementById('activate-phone').value,
          password: pw,
          twoFactorEnabled: true
        })
      });
      if (res.requires2fa) {
        show2faPrompt(res);
      } else if (res.token) {
        await enterAuthenticatedSession(res.token);
      }
    } catch (err) {
      setAuthError(err.message);
    }
  };

  // Admin Invite Form
  document.getElementById('form-admin-invite').onsubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await api('/api/auth/admin-invite/accept', {
        method: 'POST',
        body: JSON.stringify({
          inviteToken: document.getElementById('invite-code-input').value,
          email: document.getElementById('invite-email-input').value,
          name: document.getElementById('invite-name-input').value,
          employeeNumber: document.getElementById('invite-empno-input').value,
          phone: document.getElementById('invite-phone-input').value,
          password: document.getElementById('invite-password-input').value
        })
      });
      if (res.requires2fa) {
        show2faPrompt(res);
      }
    } catch (err) {
      setAuthError(err.message);
    }
  };

  // 2FA OTP Form
  document.getElementById('form-2fa-verify').onsubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await api('/api/auth/verify-2fa', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: state.pendingChallengeId,
          code: document.getElementById('otp-code-input').value
        })
      });
      await enterAuthenticatedSession(res.token);
    } catch (err) {
      setAuthError(err.message);
    }
  };

  document.getElementById('btn-otp-back').onclick = () => switchAuthTab('login');

  // Setup Wizard Conditional Prior Sales Toggle
  document.getElementById('setup-sold-before').onchange = (e) => {
    document.getElementById('setup-prior-sales-group').classList.toggle('hidden', e.target.value !== 'yes');
  };

  // Setup Wizard Submit
  document.getElementById('form-onboarding-setup').onsubmit = async (e) => {
    e.preventDefault();
    const soldBefore = document.getElementById('setup-sold-before').value === 'yes';
    try {
      const res = await api('/api/onboarding/setup', {
        method: 'POST',
        body: JSON.stringify({
          location: document.getElementById('setup-location').value,
          startDate: document.getElementById('setup-start-date').value,
          soldCarsBefore: soldBefore,
          soldWhere: soldBefore ? document.getElementById('setup-sold-where').value : '',
          soldAtPrestonBefore: soldBefore && document.getElementById('setup-preston-alumni').checked,
          jobRole: document.getElementById('setup-role').value,
          supervisorName: document.getElementById('setup-supervisor').value,
          supervisorEmail: document.getElementById('setup-supervisor-email').value
        })
      });
      state.user = res.user;
      state.checkIns = res.checkIns || [];
      state.careerPath = res.careerPath;
      showToast(`Welcome Packet emailed & logins provisioned! Paired with buddy ${res.user.assignedMentorName}.`);
      showWorkspace();
    } catch (err) {
      showToast(err.message);
    }
  };

  // Sidebar Navigation
  document.querySelectorAll('#primary-nav-list .nav-item').forEach((btn) => {
    btn.onclick = () => navigateToView(btn.dataset.view);
  });

  // Logout
  document.getElementById('btn-logout').onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    state.token = '';
    state.user = null;
    localStorage.removeItem('pag_onboarding_token');
    showAuthScreen();
  };

  // Modal Close
  document.getElementById('btn-modal-close').onclick = closeModal;
  document.getElementById('modal-backdrop').onclick = (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  };

  bootstrapSession();
});
