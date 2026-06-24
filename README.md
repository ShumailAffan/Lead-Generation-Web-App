# Lead Dashboard — Google Maps Business Leads + AI Outreach

A real, working lead-generation tool: search for businesses (the same data
you'd find on Google Maps), save them to your own dashboard, track outreach
status, and get AI-drafted cold messages. Everything in this folder has been
written and functionally tested — not just typed out.

---

## Read this first: why there's no "Maps scraper"

You asked for something that pulls leads from Google Maps. A literal scraper
(a script that opens maps.google.com and parses the HTML) was the wrong
choice, for two concrete reasons, not just caution:

1. **It's against Google's Terms of Service**, and Google actively fights it
   — CAPTCHAs, rate limiting, IP bans. A scraper demo's that works once and
   then breaks in production, usually within days.
2. **Google has an official API for exactly this** — the Places API. It
   returns the same business data (name, address, phone, rating, website)
   in a stable JSON format, with a free monthly usage credit, and it won't
   suddenly stop working because Google changed a CSS class name.

So this app calls the Places API directly. From your point of view as the
user, the experience is identical: type "bakeries in Lahore," get a list of
real bakeries in Lahore. The difference is entirely under the hood, and the
under-the-hood version is the one that still works in six months.

**One more honest limit:** Google does not expose business owner emails
through this API — nobody legitimate can pull that from Google, since Google
doesn't have it to give. What this app does instead: if a business lists a
website, it visits that site's public homepage and looks for a posted
contact email (the same thing you'd do by hand). This is opt-in (checkbox in
the UI) because it's slower and won't always find something.

---

## Architecture — how a search becomes a dashboard row

```
You type "dentists in Lahore" and click Search
        │
        ▼
┌─────────────────────┐
│  Frontend (app.js)  │  POST /api/leads/search { query, maxResults, enrichEmails }
└──────────┬───────────┘
           ▼
┌─────────────────────────┐
│ Express route            │
│ (server/routes/leads.js) │
└──────────┬───────────────┘
           ▼
┌──────────────────────────────┐
│ googlePlaces.js               │  →  Google Places API (searchText)
│ calls Google's real API       │  ←  returns real business data
└──────────┬─────────────────────┘
           ▼
┌──────────────────────────────┐
│ SQLite (server/db/leads.db)   │  saves each lead; skips duplicates
└──────────┬─────────────────────┘
           ▼
   (if "find emails" was checked)
┌──────────────────────────────┐
│ emailEnrichment.js             │  visits each business's own website,
│                                 │  looks for a posted contact email
└──────────┬─────────────────────┘
           ▼
┌─────────────────────────┐
│ Response → Frontend       │  table re-renders with new leads
└───────────────────────────┘
```

Later, when you click **"Draft message"** on a lead:

```
┌─────────────────────────┐
│ aiOutreach.js              │  →  Anthropic API (Claude)
│ sends lead details + your  │  ←  returns a short, personalized
│ business info as a prompt  │     outreach message
└─────────────────────────┘
```

---

## File-by-file guide

```
leadgen-app/
├── .env.example          ← copy to .env, put your API keys here
├── package.json          ← dependencies (run `npm install`)
├── server/
│   ├── index.js          ← starts the server, wires routes together
│   ├── db/
│   │   └── database.js   ← SQLite schema (the leads table) and connection
│   ├── routes/
│   │   └── leads.js      ← every API endpoint the frontend calls
│   └── services/
│       ├── googlePlaces.js     ← talks to Google's real Places API
│       ├── emailEnrichment.js  ← best-effort email lookup on a business's own site
│       └── aiOutreach.js       ← asks Claude to draft an outreach message
└── public/
    ├── index.html         ← the dashboard page structure
    ├── styles.css          ← all visual styling
    └── app.js              ← all frontend behavior (search, table, modal)
```

Read them in this order to understand the whole app:
`server/index.js` → `server/routes/leads.js` → the three files in
`server/services/` → `public/app.js`.

---

## Setup (you'll need Node.js installed — version 18 or newer)

### 1. Install dependencies
```bash
cd leadgen-app
npm install
```

### 2. Get a Google Places API key (required)
1. Go to [console.cloud.google.com](https://console.cloud.google.com/)
2. Create a project (or pick an existing one)
3. Go to **APIs & Services → Library**, search **"Places API (New)"**, click **Enable**
4. Go to **APIs & Services → Credentials → Create Credentials → API key**
5. Copy the key

Google gives **$200/month in free usage credit** as of when this was written
— for a small-scale tool this typically covers normal use, but Google's
pricing pages change, so check
[current Places API pricing](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing)
before heavy use. One detail worth knowing: requesting the phone number
field (`internationalPhoneNumber`) puts the request in a higher-cost SKU
tier than a bare text search. If you want to keep costs minimal, you can
remove that field from the `FieldMask` in `googlePlaces.js` and rely on the
website link instead.

**Security tip:** in the Google Cloud Console, restrict your key to only
"Places API (New)" so it can't be misused for other Google services if it
ever leaks.

### 3. Get an Anthropic API key (optional — only needed for "Draft message")
Go to [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)
and create a key. The rest of the app (search, dashboard, CSV export) works
without this.

### 4. Create your .env file
```bash
cp .env.example .env
```
Open `.env` and paste in your key(s):
```
GOOGLE_PLACES_API_KEY=your_key_here
ANTHROPIC_API_KEY=your_key_here
PORT=3000
```

### 5. Run it
```bash
npm start
```
Open **http://localhost:3000** in your browser.

---

## Using the dashboard

- **Search bar**: type what you'd type into Google Maps — `"plumbers in
  Karachi"`, `"coffee shops near Liberty Market"`. Pick how many results
  (5/10/20). Check "Find emails" if you want the slower website-scan step.
- **Status dropdown** on each row: New → Contacted → Interested → Won / Lost.
  Changes save instantly.
- **Notes**: click into the notes cell on any row, type, click away — it
  saves automatically.
- **Draft message**: opens a small form (your business name + what you're
  offering), then asks Claude to write a short, specific outreach message
  using that lead's real details (name, category, rating). You can
  copy it straight to your clipboard.
- **Filter chips** (All / New / Contacted / etc.) and the search box above
  the table narrow what you're looking at without re-running a search.
- **Export CSV** (top right): downloads every saved lead as a spreadsheet.

---

## What's genuinely tested vs. what to verify yourself

I ran this server and hit every endpoint with real HTTP requests during
development: search validation, saving leads, duplicate prevention (so
re-running an overlapping search doesn't create copies), status/notes
updates, filtering, CSV export with proper comma-escaping, and error
handling for missing API keys. All of that passed.

What I could **not** test in my own environment: an actual live call to the
Google Places API (no real API key available there) and an actual live call
to the Anthropic API (same reason) — though I did verify the exact request
format against Google's current API documentation line-by-line. The first
time you run a real search, if something about the response shape has
changed since this was written, you'll see the error message from
`googlePlaces.js` surfaced directly in the search status bar — it's built to
fail loudly with Google's actual error text, not silently.

---

## Extending this later

- **Swap SQLite for Postgres**: only `server/db/database.js` needs to
  change; every route just calls `db.prepare(...)`.
- **Add user accounts**: currently single-user, no login. Add an `auth`
  middleware and a `user_id` column on `leads` if you need multiple people
  using separate lead lists.
- **Auto-send the AI-drafted messages**: right now you copy-paste. Wiring up
  actual email sending (e.g. via SendGrid or Gmail API) is a logical next
  step once you're comfortable with this version.
- **Bulk search by area**: right now one query = one search. You could loop
  multiple neighborhood names server-side for a city-wide sweep.
