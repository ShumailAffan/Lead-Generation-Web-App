// server/routes/leads.js
//
// REST API consumed by the frontend dashboard (public/app.js).
//
// Endpoints:
//   POST   /api/leads/search        run a Google Places search, save new leads
//   GET    /api/leads               list all saved leads (the dashboard table)
//   PATCH  /api/leads/:id           update status / notes on one lead
//   DELETE /api/leads/:id           remove a lead
//   POST   /api/leads/:id/draft     ask the AI to draft an outreach message
//   GET    /api/leads/export/csv    download all leads as a CSV file

const express = require('express');
const router = express.Router();
const db = require('./database');
const { searchPlaces } = require('./googlePlaces');
const { findEmailOnWebsite } = require('./emailEnrichment');
const { draftOutreachMessage } = require('./aiOutreach');
const { stringify } = require('csv-stringify/sync');

// --- POST /api/leads/search ------------------------------------------------
// Body: { query: "dentists in Lahore", maxResults: 20, enrichEmails: true }
router.post('/search', async (req, res) => {
  const { query, maxResults = 20, enrichEmails = false } = req.body;

  if (!query || !query.trim()) {
    return res.status(400).json({ error: 'A search query is required, e.g. "dentists in Lahore".' });
  }

  try {
    const results = await searchPlaces(query.trim(), maxResults);

    const insert = db.prepare(`
      INSERT INTO leads (place_id, name, address, phone, website, rating, rating_count, category, search_query)
      VALUES (@place_id, @name, @address, @phone, @website, @rating, @rating_count, @category, @search_query)
      ON CONFLICT(place_id) DO NOTHING
    `);

    let newCount = 0;
    const savedLeads = [];

    for (const lead of results) {
      const info = insert.run({ ...lead, search_query: query.trim() });
      if (info.changes > 0) newCount++;
      savedLeads.push(lead);
    }

    // Email enrichment is optional and slower (visits each business's
    // website), so it's opt-in via the enrichEmails flag from the frontend.
    if (enrichEmails) {
      for (const lead of savedLeads) {
        if (!lead.website) continue;
        const email = await findEmailOnWebsite(lead.website);
        if (email) {
          db.prepare(`UPDATE leads SET email = ? WHERE place_id = ?`).run(email, lead.place_id);
        }
      }
    }

    const allForQuery = db
      .prepare(`SELECT * FROM leads WHERE search_query = ? ORDER BY created_at DESC`)
      .all(query.trim());

    res.json({
      message: `Found ${results.length} results, ${newCount} new leads saved.`,
      totalFound: results.length,
      newLeadsSaved: newCount,
      leads: allForQuery,
    });
  } catch (err) {
    console.error('Search error:', err.response?.data || err.message);
    res.status(500).json({
      error: 'Search failed.',
      detail: err.response?.data?.error?.message || err.message,
    });
  }
});

// --- GET /api/leads ---------------------------------------------------------
router.get('/', (req, res) => {
  const { status, search } = req.query;
  let sql = 'SELECT * FROM leads';
  const params = [];
  const conditions = [];

  if (status && status !== 'All') {
    conditions.push('status = ?');
    params.push(status);
  }
  if (search) {
    conditions.push('(name LIKE ? OR address LIKE ? OR category LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
  sql += ' ORDER BY created_at DESC';

  const leads = db.prepare(sql).all(...params);
  res.json({ leads });
});

// --- PATCH /api/leads/:id ----------------------------------------------------
// Body: any subset of { status, notes }
router.patch('/:id', (req, res) => {
  const { status, notes } = req.body;
  const fields = [];
  const params = [];

  if (status !== undefined) {
    fields.push('status = ?');
    params.push(status);
  }
  if (notes !== undefined) {
    fields.push('notes = ?');
    params.push(notes);
  }
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update.' });

  fields.push("updated_at = CURRENT_TIMESTAMP");
  params.push(req.params.id);

  db.prepare(`UPDATE leads SET ${fields.join(', ')} WHERE id = ?`).run(...params);
  const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  res.json({ lead: updated });
});

// --- DELETE /api/leads/:id ----------------------------------------------------
router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM leads WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// --- POST /api/leads/:id/draft -------------------------------------------------
// Body: { yourBusiness: "...", offer: "..." }
router.post('/:id/draft', async (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found.' });

  try {
    const message = await draftOutreachMessage(lead, req.body);
    db.prepare('UPDATE leads SET ai_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
      message,
      req.params.id
    );
    res.json({ message });
  } catch (err) {
    console.error('AI draft error:', err.response?.data || err.message);
    res.status(500).json({
      error: 'Could not draft message.',
      detail: err.response?.data?.error?.message || err.message,
    });
  }
});

// --- GET /api/leads/export/csv -------------------------------------------------
router.get('/export/csv', (req, res) => {
  const leads = db.prepare('SELECT * FROM leads ORDER BY created_at DESC').all();
  const csv = stringify(leads, { header: true });
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="leads.csv"');
  res.send(csv);
});

module.exports = router;
