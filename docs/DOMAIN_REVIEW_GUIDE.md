# Domain Review Guide (Human Reviewer Playbook)

Only an authenticated **admin** user can approve a domain for automated fetching (`allow`) through `/admin/data-sources`. Unknown domains default to `user_content_only`.

## 1. What to Read Before Deciding
1. **Terms of Use / Legal Page:** Check for explicit prohibitions against automated access, scraping, indexing, or commercial reuse.
2. **`robots.txt`:** Review `https://<domain>/robots.txt` (shown automatically in the Domain Review Shortcut) for `Disallow: /` or path restrictions covering project/listing pages.
3. **Login or Paywall:** Check whether content requires authentication, CAPTCHA, or a paid subscription. Never bypass login walls or anti-bot challenges.
4. **API or Data Licence Offers:** Prefer official public registries (e.g., state RERA portals) or licensed feeds/APIs if the site offers them.

## 2. How to Decide
- **`allow`**: Official public registries, open datasets, or sites whose Terms of Use and `robots.txt` permit automated reading of public pages without login/CAPTCHA bypass.
- **`user_content_only`**: Sites whose Terms forbid automated scraping, require login/paywall, or have unclear terms (including property portals and unreviewed builder sites). Users may still paste text, upload PDFs, or upload screenshots.
- **`blocked`**: Sites that actively block automated clients (`403` / anti-bot challenges), prohibit all reuse, or host unsafe/spam content.

## 3. What to Record
Every policy update in `/admin/data-sources` requires:
- **Reviewer Name** (human name, never blank or automated)
- **Terms URL** (direct link to the Terms of Use / Legal notice reviewed)
- **Decision** (`allow`, `user_content_only`, or `blocked`)
- **Note** (summary of `robots.txt` rules, rate-limit expectations, or licence conditions)

All changes are written to the backend `AuditLog` automatically.

## 4. When to Re-Review
- **Every 6 months** from `terms_checked_date`, OR
- **Immediately** whenever a site updates its Terms of Use, changes its `robots.txt`, or begins returning `403` / CAPTCHA / login walls.
