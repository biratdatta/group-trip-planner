# Roamies

Plan a trip with friends, for any destination: everyone adds places, the group votes, and you get a plan for each day.

- Make a trip: name, destination, number of days, group size, start date.
- Share one link. Friends sign in with Google (or, if sign-in is off, type their name once).
- Anyone adds places by name. The app finds them on a real map (OpenStreetMap).
- Each place has its own page: a flat illustration, a small map, the weather there right now (Open-Meteo), drive time from your stay, nearby photos (Wikimedia Commons), and Route and Reviews buttons that open Google Maps.
- Five tabs: Home (top picks and all places), Map, Plan, People and Settings.
- "Ideas nearby" lists well-known spots in the destination or around a place, one tap to add.
- Everyone votes Yes or No. A place is **In** when more people say yes than no.
- **Make the plan** builds a real day-by-day itinerary:
  - **Votes decide priority**: the most-voted places go in first; if there's more than fits your pace and hours, the weakest are listed under "Didn't fit".
  - **Right time of day**: sights and nature in the morning, lunch and dinner at meal times, beaches toward the afternoon, viewpoints at sunset, nightlife and night markets after dark. A lunch break or free time is added when needed.
  - **Realistic durations** per type (beach ~2.5 h, fort ~1.5 h…) with travel times, so every stop has a start time.
  - **Your style** (organizer): pace (relaxed/normal/packed), day hours, car/walking/public transport, shorter first and last day, afternoon break, must-do pins ("Day 3"), and themed days (Beach day, Heritage, Food crawl…).
  - Days stay compact by area, with no more than two of the same kind of place in a day when it can be avoided.
- **Itinerary editor** (organizer): move stops up/down or to another day, set times (which locks them), change durations, add notes, add items that aren't places (flight, check-in, scooter pickup, meal, free time), mark who's doing a stop when the group splits up, and see warnings (late finish, long travel, beach at midday, overlaps, no meal). Re-planning keeps locked stops and your own items.
- **Group**: everyone can thumbs-up/down a day and comment, and say whether they're coming each day. Expenses dated that day split between the people who came by default.
- **On the trip**: a Today card shows what's now and next, when to leave and a one-tap route; "Running late?" pushes the day back or skips a stop; rain swaps suggest trading an outdoor day for a drier one (Open-Meteo forecast); print or save the itinerary as a PDF, or copy it for WhatsApp.
- **People** (organizer): remove someone (they can't rejoin with the link until you let them back in) or hand the organizer role to someone else.
- **Money:** split trip costs like Splitwise.
  - Split equally, by exact amounts, by percentages, by shares (2 for a couple, 1 for others), or **itemized**: list a bill's items, tick who had each, and tax/tip is shared by what each person ordered. People not on the app can be included.
  - **Simplify debts** (on by default): the fewest payments that settle the whole group. Turn it off to see who owes whom directly.
  - **Any currency per expense**, converted to the trip currency at that day's ECB rate (Frankfurter), with a fallback source; you can type your own rate.
  - **Receipt photos**, shrunk in the browser (~300 KB) and stored in D1, visible only to trip members.
  - **Pay with UPI**: members add their UPI ID; people who owe them get a button that opens GPay/PhonePe/Paytm with the amount filled in, then tap Mark paid.
  - **Spending charts** by category, by person and by day, and CSV export with original currencies.
- **Organizer:** whoever creates a trip is its organizer. Only they can make or change the plan, set the stay, change trip settings (name, days, dates, currency) and delete the trip. Everyone can add places, vote, add expenses and record payments. People can remove places and expenses they added themselves; the organizer can remove anything. These rules are checked on the server.
- Changes show up on everyone's phone within about 5 seconds.

## Security

- Every trip request needs a Google sign-in. Votes, places and expenses are always saved under the signed-in person's name, whatever the page sends.
- Writes from other websites are refused (Origin check plus SameSite cookies). Sessions are random tokens in HttpOnly cookies.
- All database queries use bound parameters. Expenses are checked on the server: amounts in whole cents, and splits must add up exactly.
- Cloudflare rate limits: 120 changes a minute per person and 20 sign-in attempts a minute per IP address (`ratelimits` in `wrangler.jsonc`).
- `public/_headers` sets a Content Security Policy, blocks framing and sets other safe defaults.
- Database upgrades only add tables and columns, never change or remove existing data.

## Cost

Runs on Cloudflare's free plan (Workers + D1). The map, search, routes, photos and ideas use free public services with no API key:

| What | Service | Key needed |
|---|---|---|
| Map | OpenStreetMap tiles | No |
| Search | Photon (komoot) | No |
| Routes and drive times | OSRM public server | No |
| Ideas | Overpass API | No |
| Photos | Wikimedia Commons | No |
| Weather now | Open-Meteo | No |
| Ratings inside the app (optional) | Google Places API (New) | Yes, with billing on |

These free services are shared and rate-limited, which is fine for a group of friends. If one is busy, the app falls back to straight-line estimates (shown dashed on the map, marked "estimate").

## Put it live (once)

You need Node.js 18+ and a free Cloudflare account.

```bash
bash deploy.sh
```

This signs you in to Cloudflare in your browser, creates the database, and publishes the app. It prints your link, like `https://group-trip-planner.<your-subdomain>.workers.dev`. Run it again after any change.

Live at **https://roamies.biratdatta.tech** (set under `routes` in `wrangler.jsonc`). The repo is connected to Cloudflare Builds, so every push to `main` deploys automatically.

## Google sign-in

With sign-in on, everyone signs in with their Google account before they see a trip. Their Google name and photo show next to what they add and how they vote, and nobody can vote under someone else's name. If two people share a name, the second one gets their email name added, like "Asha (asha.k)".

It's off until you add a Client ID. While it's off, people type their name as before.

1. Go to Google Cloud Console → **APIs & Services → OAuth consent screen**. Pick **External**, give the app a name and your email. Basic sign-in (name, email, photo) needs no review. While the app is in "Testing", only the test users you add can sign in, so add your friends there, or press **Publish app**.
2. Go to **Credentials → Create credentials → OAuth client ID → Web application**. Under **Authorized JavaScript origins** add:
   - `http://localhost` and `http://localhost:8787` (for running it on your Mac)
   - your live link, like `https://group-trip-planner.<your-subdomain>.workers.dev`
   
   You don't need any redirect URIs.
3. Copy the Client ID (it ends in `.apps.googleusercontent.com`) into `wrangler.jsonc`:
   ```jsonc
   "vars": { "GOOGLE_CLIENT_ID": "1234-abc.apps.googleusercontent.com" },
   ```
4. Run `npx wrangler dev` (open **http://localhost:8787**, not 127.0.0.1) or `bash deploy.sh`.

How it works: the page gets a signed token from Google, the Worker checks the signature with Google's public keys, then keeps a 30-day session in the D1 database and an HttpOnly cookie. No password or secret is stored, and there's no extra setup.

## Optional: Google ratings and photos inside the app

Without a key, each place has a "Photos & reviews" button that opens its Google Maps page for free. To show the Google star rating and a Google photo inside the app instead:

1. In Google Cloud, enable **Places API (New)**, turn on billing, and create an API key restricted to that API.
2. `npx wrangler secret put GOOGLE_PLACES_KEY` and paste the key.

Results are cached for 6 hours per place. Google charges per call above its free monthly usage, so check Google's current pricing before turning this on.

## Run locally

```bash
npm install
npx wrangler dev        # http://localhost:8787
npm test                # planner tests
```

Opening `public/index.html` without the Worker runs a demo mode that keeps everything in that browser.

## Files

- `src/worker.js`: the API (trips, places, votes, plan) on D1. Tables are created on first use.
- `src/auth.js`: Google sign-in: checks Google's token and keeps sessions.
- `public/js/app.js`: the page.
- `public/js/providers.js`: map search, routes, photos, ideas.
- `public/js/art.js`: the flat illustrations, drawn in code.
- `public/js/planner.js`: splits places into days and orders each day.
- `public/js/store.js`: shared (Cloudflare) and demo (this browser) storage.
- `public/js/sample.js`: the sample Goa trip used only in demo mode.
