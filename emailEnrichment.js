// server/services/emailEnrichment.js
//
// Google Places never returns an owner's email — Google doesn't expose that
// data, full stop. What we CAN legitimately do: if the business lists their
// own website, fetch that public page and look for a visible email address
// (mailto: links or plain text). This is the same as a human visiting the
// site and reading the contact page — it's public data the business chose
// to publish, not data pulled from Google.
//
// This is best-effort and will often come back empty. That's expected and
// correct: not every business publishes an email on their homepage.

const axios = require('axios');
const cheerio = require('cheerio');

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

// Common throwaway addresses that aren't useful as a lead contact
const IGNORE_LIST = ['example.com', 'sentry.io', 'wixpress.com', 'godaddy.com'];

async function findEmailOnWebsite(url) {
  if (!url) return null;

  try {
    const { data: html } = await axios.get(url, {
      timeout: 8000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LeadDashboardBot/1.0)' },
      maxRedirects: 3,
    });

    const $ = cheerio.load(html);

    // 1. Prefer explicit mailto: links — highest confidence
    const mailtoLink = $('a[href^="mailto:"]').first().attr('href');
    if (mailtoLink) {
      const email = mailtoLink.replace('mailto:', '').split('?')[0].trim();
      if (email && !IGNORE_LIST.some((d) => email.includes(d))) return email;
    }

    // 2. Fall back to scanning visible text for an email pattern
    const bodyText = $('body').text();
    const matches = bodyText.match(EMAIL_REGEX) || [];
    const clean = matches.find((m) => !IGNORE_LIST.some((d) => m.includes(d)));
    return clean || null;
  } catch (err) {
    // Site down, blocked us, timed out, whatever — fail quietly.
    // This is enrichment, not a critical path; one bad site shouldn't
    // break the whole search batch.
    return null;
  }
}

module.exports = { findEmailOnWebsite };
