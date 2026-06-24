// server/services/aiOutreach.js
//
// This is the actual "AI" in this app: given a lead's details, ask Claude
// to draft a short, personalized outreach message. This is genuinely useful
// (saves you writing 50 cold emails by hand) rather than being an "AI"
// label stuck onto a plain data scraper.
//
// Requires ANTHROPIC_API_KEY in your .env file.
// Get one at: https://console.anthropic.com/settings/keys

const axios = require('axios');

const API_KEY = process.env.ANTHROPIC_API_KEY;
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';

async function draftOutreachMessage(lead, { yourBusiness, offer } = {}) {
  if (!API_KEY) {
    throw new Error('ANTHROPIC_API_KEY is not set. Add it to your .env file.');
  }

  const prompt = `You are helping a small business owner write a short, genuine cold outreach message.

Recipient business:
- Name: ${lead.name}
- Category: ${lead.category || 'unknown'}
- Address: ${lead.address || 'unknown'}
- Rating: ${lead.rating ?? 'unknown'} (${lead.rating_count ?? 0} reviews)

Sender's business: ${yourBusiness || 'a local service provider'}
What the sender offers: ${offer || 'a service that could help this business grow'}

Write a short (under 100 words), specific, non-spammy outreach message.
Mention something concrete about their business (category, rating, or location) to show this isn't a mass template.
No subject line, no greeting placeholders like [Name] — write it ready to send.
Plain text only.`;

  const response = await axios.post(
    ANTHROPIC_URL,
    {
      model: 'claude-sonnet-4-6',
      max_tokens: 300,
      messages: [{ role: 'user', content: prompt }],
    },
    {
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': API_KEY,
        'anthropic-version': '2023-06-01',
      },
    }
  );

  const textBlock = response.data.content.find((b) => b.type === 'text');
  return textBlock ? textBlock.text.trim() : '';
}

module.exports = { draftOutreachMessage };
