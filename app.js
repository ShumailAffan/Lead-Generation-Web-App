// public/app.js
//
// All frontend logic for the dashboard. No framework — plain JS talking to
// the REST API in server/routes/leads.js. Kept in one file since the app
// is small; if it grows, split into modules (api.js, table.js, modal.js).

const els = {
  searchForm: document.getElementById('searchForm'),
  query: document.getElementById('query'),
  maxResults: document.getElementById('maxResults'),
  enrichEmails: document.getElementById('enrichEmails'),
  searchBtn: document.getElementById('searchBtn'),
  searchStatus: document.getElementById('searchStatus'),
  leadsBody: document.getElementById('leadsBody'),
  emptyState: document.getElementById('emptyState'),
  statusFilters: document.getElementById('statusFilters'),
  tableSearch: document.getElementById('tableSearch'),
  statTotal: document.getElementById('statTotal'),
  statNew: document.getElementById('statNew'),
  statContacted: document.getElementById('statContacted'),
  statWon: document.getElementById('statWon'),
  // modal
  modalBackdrop: document.getElementById('modalBackdrop'),
  modalLeadName: document.getElementById('modalLeadName'),
  modalClose: document.getElementById('modalClose'),
  yourBusiness: document.getElementById('yourBusiness'),
  offer: document.getElementById('offer'),
  generateBtn: document.getElementById('generateBtn'),
  aiOutput: document.getElementById('aiOutput'),
  aiOutputText: document.getElementById('aiOutputText'),
  copyBtn: document.getElementById('copyBtn'),
  modalError: document.getElementById('modalError'),
};

let state = {
  leads: [],
  statusFilter: 'All',
  textFilter: '',
  activeLeadId: null,
};

// ---------------------------------------------------------------------------
// Data fetching
// ---------------------------------------------------------------------------

async function loadLeads() {
  const res = await fetch('/api/leads');
  const data = await res.json();
  state.leads = data.leads || [];
  renderStats();
  renderTable();
}

async function runSearch(e) {
  e.preventDefault();
  const query = els.query.value.trim();
  if (!query) return;

  setSearching(true);
  setStatus('Searching Google Maps…', null);

  try {
    const res = await fetch('/api/leads/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        maxResults: Number(els.maxResults.value),
        enrichEmails: els.enrichEmails.checked,
      }),
    });
    const data = await res.json();

    if (!res.ok) {
      setStatus(data.detail || data.error || 'Search failed.', 'error');
    } else {
      setStatus(data.message, 'success');
      await loadLeads();
    }
  } catch (err) {
    setStatus('Could not reach the server. Is it running?', 'error');
  } finally {
    setSearching(false);
  }
}

async function updateLead(id, patch) {
  const res = await fetch(`/api/leads/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await res.json();
  const idx = state.leads.findIndex((l) => l.id === id);
  if (idx !== -1) state.leads[idx] = data.lead;
  renderStats();
}

async function deleteLead(id) {
  if (!confirm('Remove this lead from your dashboard?')) return;
  await fetch(`/api/leads/${id}`, { method: 'DELETE' });
  state.leads = state.leads.filter((l) => l.id !== id);
  renderStats();
  renderTable();
}

async function generateDraft() {
  const id = state.activeLeadId;
  els.modalError.hidden = true;
  els.generateBtn.disabled = true;
  els.generateBtn.textContent = 'Generating…';

  try {
    const res = await fetch(`/api/leads/${id}/draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        yourBusiness: els.yourBusiness.value.trim(),
        offer: els.offer.value.trim(),
      }),
    });
    const data = await res.json();

    if (!res.ok) {
      els.modalError.textContent = data.detail || data.error || 'Something went wrong.';
      els.modalError.hidden = false;
    } else {
      els.aiOutputText.value = data.message;
      els.aiOutput.hidden = false;
      const idx = state.leads.findIndex((l) => l.id === id);
      if (idx !== -1) state.leads[idx].ai_message = data.message;
      renderTable();
    }
  } catch (err) {
    els.modalError.textContent = 'Could not reach the server.';
    els.modalError.hidden = false;
  } finally {
    els.generateBtn.disabled = false;
    els.generateBtn.textContent = 'Generate message';
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderStats() {
  const total = state.leads.length;
  const byStatus = (s) => state.leads.filter((l) => l.status === s).length;
  els.statTotal.textContent = total;
  els.statNew.textContent = byStatus('New');
  els.statContacted.textContent = byStatus('Contacted');
  els.statWon.textContent = byStatus('Won');
}

function getFilteredLeads() {
  return state.leads.filter((lead) => {
    if (state.statusFilter !== 'All' && lead.status !== state.statusFilter) return false;
    if (state.textFilter) {
      const haystack = `${lead.name} ${lead.address} ${lead.category}`.toLowerCase();
      if (!haystack.includes(state.textFilter.toLowerCase())) return false;
    }
    return true;
  });
}

function renderTable() {
  const filtered = getFilteredLeads();
  els.emptyState.hidden = filtered.length > 0;
  els.leadsBody.innerHTML = filtered.map(rowTemplate).join('');
}

function rowTemplate(lead) {
  const statuses = ['New', 'Contacted', 'Interested', 'Won', 'Lost'];
  const statusOptions = statuses
    .map((s) => `<option value="${s}" ${s === lead.status ? 'selected' : ''}>${s}</option>`)
    .join('');

  const ratingHtml = lead.rating
    ? `${lead.rating.toFixed(1)}★ <span class="count">(${lead.rating_count || 0})</span>`
    : '<span class="count">—</span>';

  const phoneHtml = lead.phone
    ? `<span class="cell-contact-row">${escapeHtml(lead.phone)}</span>`
    : '';
  const websiteHtml = lead.website
    ? `<a class="cell-link cell-contact-row" href="${escapeAttr(lead.website)}" target="_blank" rel="noopener">${truncate(lead.website, 28)}</a>`
    : '';
  const emailHtml = lead.email
    ? `<span class="cell-contact-row">${escapeHtml(lead.email)}</span>`
    : (lead.website ? '' : `<span class="cell-contact-row muted">No contact found</span>`);

  const contactHtml = phoneHtml + websiteHtml + emailHtml ||
    `<span class="cell-contact-row muted">No contact found</span>`;

  const aiPreview = lead.ai_message
    ? `<span class="ai-cell-text" title="${escapeAttr(lead.ai_message)}">${escapeHtml(lead.ai_message)}</span>`
    : '';

  return `
    <tr data-id="${lead.id}">
      <td>
        <span class="cell-name">${escapeHtml(lead.name)}</span>
        <span class="cell-address">${escapeHtml(lead.address || '')}</span>
      </td>
      <td>${escapeHtml(lead.category || '—')}</td>
      <td class="cell-rating">${ratingHtml}</td>
      <td>${contactHtml}</td>
      <td>
        <select class="status-select status-${lead.status}" data-action="status" data-id="${lead.id}">
          ${statusOptions}
        </select>
      </td>
      <td>
        <textarea class="notes-input" rows="1" data-action="notes" data-id="${lead.id}" placeholder="Add note…">${escapeHtml(lead.notes || '')}</textarea>
      </td>
      <td>
        ${aiPreview}
        <button class="btn-draft" data-action="draft" data-id="${lead.id}">
          ${lead.ai_message ? 'Regenerate' : 'Draft message'}
        </button>
      </td>
      <td>
        <button class="btn-delete" data-action="delete" data-id="${lead.id}" title="Remove lead">×</button>
      </td>
    </tr>
  `;
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

function setSearching(isSearching) {
  els.searchBtn.disabled = isSearching;
  els.searchBtn.querySelector('.btn-text').textContent = isSearching ? 'Searching…' : 'Search';
  els.searchBtn.querySelector('.btn-spinner').hidden = !isSearching;
}

function setStatus(message, kind) {
  els.searchStatus.textContent = message;
  els.searchStatus.classList.remove('is-error', 'is-success');
  if (kind === 'error') els.searchStatus.classList.add('is-error');
  if (kind === 'success') els.searchStatus.classList.add('is-success');
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
function escapeAttr(str = '') {
  return escapeHtml(str).replace(/"/g, '&quot;');
}
function truncate(str = '', n) {
  return str.length > n ? str.slice(0, n) + '…' : str;
}

function openModal(leadId) {
  const lead = state.leads.find((l) => l.id === leadId);
  if (!lead) return;
  state.activeLeadId = leadId;
  els.modalLeadName.textContent = `Draft outreach — ${lead.name}`;
  els.modalError.hidden = true;
  els.aiOutput.hidden = !lead.ai_message;
  els.aiOutputText.value = lead.ai_message || '';
  els.modalBackdrop.hidden = false;
}

function closeModal() {
  els.modalBackdrop.hidden = true;
  state.activeLeadId = null;
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

els.searchForm.addEventListener('submit', runSearch);

els.statusFilters.addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-chip');
  if (!btn) return;
  state.statusFilter = btn.dataset.status;
  [...els.statusFilters.children].forEach((c) => c.classList.toggle('active', c === btn));
  renderTable();
});

els.tableSearch.addEventListener('input', (e) => {
  state.textFilter = e.target.value;
  renderTable();
});

els.leadsBody.addEventListener('change', (e) => {
  const id = Number(e.target.dataset.id);
  if (e.target.dataset.action === 'status') {
    e.target.className = `status-select status-${e.target.value}`;
    updateLead(id, { status: e.target.value });
  }
});

els.leadsBody.addEventListener('blur', (e) => {
  if (e.target.dataset.action === 'notes') {
    updateLead(Number(e.target.dataset.id), { notes: e.target.value });
  }
}, true);

els.leadsBody.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  if (btn.dataset.action === 'delete') deleteLead(id);
  if (btn.dataset.action === 'draft') openModal(id);
});

els.modalClose.addEventListener('click', closeModal);
els.modalBackdrop.addEventListener('click', (e) => {
  if (e.target === els.modalBackdrop) closeModal();
});
els.generateBtn.addEventListener('click', generateDraft);
els.copyBtn.addEventListener('click', () => {
  navigator.clipboard.writeText(els.aiOutputText.value);
  els.copyBtn.textContent = 'Copied!';
  setTimeout(() => (els.copyBtn.textContent = 'Copy to clipboard'), 1500);
});

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

loadLeads();
