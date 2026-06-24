// Entry point. Starts the Express server, serves the frontend dashboard
// as static files, and mounts the /api/leads routes.
//
// Run with: npm start

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const leadsRouter = require('./leads');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Serve the dashboard from the project root so index.html, app.js, and styles.css work.
app.use(express.static(path.join(__dirname)));

// API
app.use('/api/leads', leadsRouter);

// Basic health check — useful to confirm the server + .env are wired up
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    googlePlacesConfigured: Boolean(process.env.GOOGLE_PLACES_API_KEY),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
  });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\nLead dashboard running at http://localhost:${PORT}`);
    console.log(`Health check:          http://localhost:${PORT}/api/health\n`);
  });
}

module.exports = app;
