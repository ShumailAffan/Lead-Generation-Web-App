// server/services/googlePlaces.js
//
// WHY THIS FILE EXISTS INSTEAD OF A "MAPS SCRAPER":
// Google's Terms of Service forbid scraping Maps/Search result pages, and
// Google actively detects and blocks scraping (CAPTCHAs, IP bans, broken
// selectors every time they change the page's HTML). A scraper looks like
// it works in a demo and then dies in production.
//
// The Google Places API is Google's own official, supported way to get this
// exact data programmatically. It has a free monthly credit, predictable
// pricing after that, and won't suddenly stop working. This file wraps it.
//
// You need an API key: https://console.cloud.google.com/
//   1. Create a project
//   2. Enable "Places API (New)"
//   3. Create credentials -> API key
//   4. Put it in your .env file as GOOGLE_PLACES_API_KEY

const axios = require('axios');

const API_KEY = process.env.GOOGLE_PLACES_API_KEY;
const TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const PLACE_DETAILS_URL = (placeId) => `https://places.googleapis.com/v1/places/${placeId}`;

/**
 * Searches Google Places by free-text query, e.g. "dentists in Lahore".
 * Returns an array of normalized lead objects.
 *
 * Uses the new Places API (v1) "Text Search" endpoint, which is the direct
 * programmatic equivalent of typing a search into Google Maps.
 */
async function searchPlaces(query, maxResults = 20) {
  if (!API_KEY) {
    throw new Error(
      'GOOGLE_PLACES_API_KEY is not set. Add it to your .env file. See server/services/googlePlaces.js for setup steps.'
    );
  }

  const response = await axios.post(
    TEXT_SEARCH_URL,
    {
      textQuery: query,
      maxResultCount: Math.min(maxResults, 20), // API hard limit per page is 20
    },
    {
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': API_KEY,
        // FieldMask controls both what you get back AND what you're billed for.
        // Only request fields you actually use.
        'X-Goog-FieldMask': [
          'places.id',
          'places.displayName',
          'places.formattedAddress',
          'places.internationalPhoneNumber',
          'places.websiteUri',
          'places.rating',
          'places.userRatingCount',
          'places.primaryTypeDisplayName',
        ].join(','),
      },
    }
  );

  const places = response.data.places || [];

  return places.map((p) => ({
    place_id: p.id,
    name: p.displayName?.text || 'Unknown',
    address: p.formattedAddress || '',
    phone: p.internationalPhoneNumber || '',
    website: p.websiteUri || '',
    rating: p.rating ?? null,
    rating_count: p.userRatingCount ?? null,
    category: p.primaryTypeDisplayName?.text || '',
  }));
}

module.exports = { searchPlaces };
