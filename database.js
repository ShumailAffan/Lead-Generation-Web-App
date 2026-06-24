// Lightweight JSON-backed storage for the lead dashboard.
// This keeps the app self-contained and works without native database builds.

const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.LEADS_DB_PATH || path.join(__dirname, 'leads.json');

function getDbFilePath() {
  if (process.env.LEADS_DB_PATH) return process.env.LEADS_DB_PATH;
  return path.join(__dirname, 'leads.json');
}

class JsonDatabase {
  constructor(filePath) {
    this.filePath = filePath;
    this.leads = this.load();
    this.nextId = this.leads.reduce((max, lead) => Math.max(max, Number(lead.id) || 0), 0) + 1;
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        fs.writeFileSync(this.filePath, '[]', 'utf8');
        return [];
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      return JSON.parse(raw);
    } catch (error) {
      console.warn('Falling back to an empty lead store:', error.message);
      return [];
    }
  }

  save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.leads, null, 2), 'utf8');
  }

  prepare(sql) {
    return new Statement(this, sql);
  }

  exec(sql) {
    return sql;
  }
}

class Statement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql.trim();
  }

  run(...params) {
    const values = params[0] && typeof params[0] === 'object' && !Array.isArray(params[0])
      ? params[0]
      : params;

    if (this.sql.startsWith('INSERT INTO leads')) {
      return this.insert(values);
    }

    if (this.sql.startsWith('UPDATE leads')) {
      return this.update(values);
    }

    if (this.sql.startsWith('DELETE FROM leads')) {
      return this.delete(values);
    }

    return { changes: 0 };
  }

  get(...params) {
    return this.all(...params)[0] || null;
  }

  all(...params) {
    const values = params[0] && typeof params[0] === 'object' && !Array.isArray(params[0])
      ? params[0]
      : params;

    if (!this.sql.startsWith('SELECT')) return [];

    const normalized = this.sql.replace(/\s+/g, ' ').trim();
    const clause = normalized.replace(/^SELECT \* FROM leads/i, '').trim();

    if (!clause) {
      return [...this.db.leads].sort(sortByCreatedAtDesc);
    }

    if (clause.startsWith('WHERE')) {
      const whereClause = clause.replace(/^WHERE\s+/i, '').replace(/\s+ORDER BY created_at DESC$/i, '').trim();
      const filtered = this.db.leads.filter((lead) => matchesWhere(whereClause, lead, values));
      return [...filtered].sort(sortByCreatedAtDesc);
    }

    return [];
  }

  insert(values) {
    const placeId = values.place_id || values[0];
    if (placeId) {
      const existing = this.db.leads.find((lead) => lead.place_id === placeId);
      if (existing) {
        return { changes: 0, lastInsertRowid: existing.id };
      }
    }

    const lead = {
      id: this.db.nextId++,
      place_id: values.place_id || values[0] || '',
      name: values.name || values[1] || '',
      address: values.address || '',
      phone: values.phone || '',
      website: values.website || '',
      email: values.email || '',
      rating: values.rating ?? null,
      rating_count: values.rating_count ?? null,
      category: values.category || '',
      search_query: values.search_query || '',
      status: values.status || 'New',
      notes: values.notes || '',
      ai_message: values.ai_message || '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.db.leads.push(lead);
    this.db.save();
    return { changes: 1, lastInsertRowid: lead.id };
  }

  update(values) {
    const match = this.sql.match(/UPDATE leads SET (.+) WHERE id = \?/i);
    if (!match) return { changes: 0 };

    const id = Number(values[values.length - 1]);
    const lead = this.db.leads.find((item) => Number(item.id) === id);
    if (!lead) return { changes: 0 };

    const assignments = match[1].split(',').map((part) => part.trim());
    const updateValues = Array.isArray(values) ? values.slice(0, -1) : Object.values(values).filter((_, index) => index < Object.keys(values).length - 1);

    assignments.forEach((assignment, index) => {
      if (assignment === 'updated_at = CURRENT_TIMESTAMP') {
        lead.updated_at = new Date().toISOString();
        return;
      }
      const [field] = assignment.split('=');
      if (!field) return;
      lead[field.trim()] = updateValues[index];
    });

    lead.updated_at = new Date().toISOString();
    this.db.save();
    return { changes: 1, lastInsertRowid: lead.id };
  }

  delete(values) {
    const id = Number(values[0]);
    const before = this.db.leads.length;
    this.db.leads = this.db.leads.filter((lead) => Number(lead.id) !== id);
    this.db.save();
    return { changes: before === this.db.leads.length ? 0 : 1 };
  }
}

function sortByCreatedAtDesc(a, b) {
  return new Date(b.created_at || 0) - new Date(a.created_at || 0);
}

function matchesWhere(clause, lead, values) {
  const normalized = clause.trim();
  if (!normalized) return true;

  if (normalized.includes('name LIKE') || normalized.includes('address LIKE') || normalized.includes('category LIKE')) {
    const chunks = normalized.split(' OR ').map((chunk) => chunk.trim());
    const paramValues = Array.isArray(values) ? values : Object.values(values);
    return chunks.some((chunk) => {
      const [fieldName] = chunk.split(' LIKE ');
      const target = String(lead[fieldName] || '').toLowerCase();
      const searchValue = String(paramValues[0] || '').replace(/^['"]|['"]$/g, '').toLowerCase();
      return target.includes(searchValue);
    });
  }

  if (normalized.includes('=') && normalized.includes('?')) {
    const [fieldName] = normalized.split('=');
    const paramValue = Array.isArray(values) ? values[0] : Object.values(values)[0];
    const expected = String(paramValue).trim().replace(/^['"]|['"]$/g, '');
    return String(lead[fieldName.trim()] || '') === expected;
  }

  if (normalized.includes('LIKE') && normalized.includes('?')) {
    const [fieldName] = normalized.split(' LIKE ');
    const paramValue = Array.isArray(values) ? values[0] : Object.values(values)[0];
    const expected = String(paramValue).trim().replace(/^['"]|['"]$/g, '').toLowerCase();
    return String(lead[fieldName.trim()] || '').toLowerCase().includes(expected);
  }

  return true;
}

const db = new JsonDatabase(getDbFilePath());
module.exports = db;
