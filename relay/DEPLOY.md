# Price relay: let the hosted page check new tips

The GitHub Pages copy of Tip Trail can't fetch prices by itself (browsers block calls to the price feed).
This tiny Cloudflare Worker fetches prices for it. It never sees the tip text: only a stock name or symbol.

**Cost:** Cloudflare Workers free plan, 100,000 requests a day, no card needed. ₹0.
**What it can do:** two read-only lookups (`/api/search`, `/api/bars`), cached for 12 hours. Only your site (and localhost) may call it.
**Caveat:** it passes on free Yahoo Finance data. Fine for a non-commercial demo; don't sell access to it.

## Steps (about 10 minutes, done by the repo owner)

1. Create a free account at https://dash.cloudflare.com/sign-up (your email and password; no card).
2. In `relay/wrangler.toml`, replace `YOUR-GITHUB-USERNAME` with your GitHub username.
3. In a terminal, from the `relay` folder:

```powershell
npx wrangler@3 login
```

```powershell
npx wrangler@3 deploy
```

4. Wrangler prints a URL like `https://tip-trail-relay.<your-subdomain>.workers.dev`. Put it in `web/config.mjs`:

```js
export const RELAY = "https://tip-trail-relay.<your-subdomain>.workers.dev";
```

5. Commit and push. The Pages site can now check any tip.

Test it: open `https://tip-trail-relay.<your-subdomain>.workers.dev/api/search?q=SAIL&market=IN`. You should see Steel Authority of India.
