# Style AI: project notes

FOR A FUTURE AI: read sections 2 (rules), 13 to 20 (features, current plan and specs) and 14 (what is unverified) first. Sections 1 to 12 are the earlier snapshot of the project.

Last updated 2026-11-08. Repo: github.com/lytone-lab/style-ai. Local path: F:\STYLE.AI. Package name: style-ai-waitlist.
This file records decisions, test results, research and rules so work can resume without the chat history.

## 1. What the product is
"Cal AI for fashion": a mobile-first AI wardrobe app. Loop: scan an outfit photo, AI detects the garments, pieces are saved to a closet as cutouts, the app tracks wears, cost-per-wear, versatility and colours, and suggests missing pieces.

## 2. Working rules (how to help me)
- I work ONLY in Windows PowerShell 5.1, no editor and no GUI. Every change must be a pasteable script that writes the files. Never say "create a file and paste this".
- Patch shape: (1) read-only checks, (2) dry run in memory with an exact-string COUNT CHECK per anchor (throw and write NOTHING if a count is wrong), (3) git add -A, git commit "snapshot ...", print the revert command (git reset --hard <sha>), (4) write with UTF-8 no BOM, (5) verify with Select-String, run .\node_modules\.bin\tsc.cmd --noEmit and print the exit code.
- Never guess file contents or paths. If a file has not been seen, give a read-only command that prints it with line numbers and wait.
- Never claim success without seeing the tsc exit code or a screenshot from me.
- Installs only as: npm.cmd install <pkg> --legacy-peer-deps --prefer-offline --loglevel http --fetch-retries=10 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000. Never run npm audit fix --force. My network is very bad and drops (ECONNRESET, schannel closed abruptly).
- Big downloads: curl.exe -L --fail --show-error -C - inside an OUTER PowerShell loop that re-reads the file size each attempt. Do NOT use curl's own --retry (it restarts from zero). Add --connect-timeout 30 --speed-limit 1000 --speed-time 60 as a stall guard. Verify the SHA-256 at the end.
- Be terse. One step per message. Bold the key takeaway. Never tell me to rest or take a break.
- PowerShell gotchas: a one-item array of arrays gets flattened (use ,@(...)). Use single-quoted here-strings so $ and backticks are not expanded. Use [regex]/Substring for multi-line replaces. PSReadLine "Oops, something went wrong" and Git LF/CRLF warnings are harmless noise.
- NEW RULE (2026-11-08): before proposing or building ANY feature or UI/UX, first explain elaborately how existing fashion apps and Cal AI look and apply that feature (flow, screens, what is free or paid) and what users say in reviews. I do not use these apps myself. State the quality of the sources.

## 3. Stack
Next.js 15.5 (App Router, webpack in dev), React 19, Tailwind v4 (tokens in @theme static in src/app/globals.css), TypeScript, Supabase (Auth, Postgres, Storage bucket "outfits"), Groq (model qwen/qwen3.8-27b for the vision outfit check, gap suggestions and the outfit builder), Cloudflare Workers AI (FLUX.1 schnell for wishlist previews), @imgly/background-removal 1.7 (client-side), onnxruntime-web 1.21.0 (must stay installed), zustand 5, vaul, recharts 3.
Env variable NAMES in .env.local: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, NEXT_PUBLIC_DEV_PREMIUM (dev-only premium switch: remove before deploying).
Design: cream "paper editorial" with oxblood accent, serif headings, max-w-md mobile column. NOTE: two sets of token values have been quoted (canvas #F5F2EC / accent #8C1D2C versus #FAF8F5 / #6B1D2C). Read globals.css before relying on either.

## 4. Product decisions
- Lasso crop is FREE for everyone (it is only a canvas polygon clip, no AI cost). The premium gate was built and then removed.
- Free users: AI auto-detection and cutouts with a MONTHLY CAP (the number is undecided and depends on cost per scan). Manual box and lasso are always free.
- Premium: AI-rebuilt studio images, higher quality, retries, more scans.
- For premium, closet pieces are the AI-rebuilt images, saved ONLY AFTER I approve them. Keep the real cutout too (one-tap "use original").
- The user verifies each piece in the "Pieces identified" slides; rejecting makes the AI reconsider and regenerate. Retries are capped (2 to 3), then the manual crop opens.
- Cutout segmentation will run on a server (not in the browser). The host is NOT chosen yet.
- Premium status, quotas and rate limits must be enforced server-side, never only in the app.
- Workflow I want: photo from storage now (live camera later), outfit analysed, premium users get pieces extracted and regenerated automatically, I verify them.

## 5. Redesigned pipeline (one scan)
1. Upload on the phone: downscale to about 1024 px, keep the offline queue.
2. Analyse (Groq, existing /api/outfit-check, to be extended): per piece return name, category (top, bottom, outerwear, dress, shoes, bag, accessory), colour, pattern/material, visibility (full, partial, hidden) with what covers it, and a confidence marker. Cap at about 6 pieces. Rough positions or boxes are an untested idea.
3. Locate and cut out (server): clothes-parsing model labels pixels. Map each analysed piece to labels (top to upper-clothes, bottom to pants/skirt/dress, shoes to both shoe labels, bag to bag). The analysis wins when they disagree. Clean up: drop stray fragments, tidy edges. For layered same-class garments, try splitting by the analysed colours (untested idea).
4. Decide whether a piece needs rebuilding: partial/hidden per analysis, or fragmented or tiny mask. Clean and fully visible pieces keep the real cutout. Free users who need help see a "Complete with Premium" hint plus the manual tools. Premium goes to step 5.
5. Rebuild (premium, Cloudflare FLUX.2 klein 4B): inputs are a crop of my photo around the piece plus the real cutout, with a prompt built from the analysis (no typing). Safeguards: compare the result's dominant colour with the real pixels and auto-retry once on drift; if the content filter blocks it, retry with a tighter garment crop, then fall back to manual. Input images under 512 px (448 used in tests).
6. Review slides: shimmer tiles that fill as each piece finishes (3 in parallel), badge "AI rebuilt" or "From your photo", accept and reject buttons. Reject reasons: wrong colour, wrong shape, not my item, still cut off. Save stores only accepted pieces.
7. Save: existing saveOutfit pipeline plus provenance in attrs (rebuilt or not, model, version) and a usage counter.
Where things run: analysis on Groq (exists), cutout on a server (TBD), rebuild on Cloudflare (tested), quality checks and manual crop on the phone.
Server needs: user_plans table (SQL proposed, NOT confirmed run), a usage counter, quota checks in every route.

## 6. What was tested (results)
Segmentation model: SegFormer b2 clothes (quantized ONNX, 28,837,959 bytes, sha256 2b18fbdd196a7ee12702c2fceaa6f812fe70d1154573a43bd62667b9157ee48d) from Xenova/segformer_b2_clothes. Full fp32 is about 105 MB and fp16 about 53 MB (fp16 not tried; may not run on the CPU wasm path). Input 512x512, ImageNet mean/std, output logits 1x18x128x128. 18 labels: Background, Hat, Hair, Sunglasses, Upper-clothes, Skirt, Pants, Dress, Belt, Left-shoe, Right-shoe, Face, Left-leg, Right-leg, Left-arm, Right-arm, Bag, Scarf.
In the browser (onnxruntime-web, 1 thread): first model load about 51 s, inference about 15 to 37 s per photo. Too slow, so it goes server-side.
Worked well: denim jacket, red pants and beanie, cargo set with sneakers, floral dress. Failed: sandals (tiny fragments), unusual runway ribbon dress (shredded), flat-lays (shirt and pants merged, hanger read as Hat, pants read as Bag), suit (jacket, vest and trousers all Upper-clothes), same-class layers. Hidden parts (denim pants under the jacket) stay cut off. My mask cleanup (majority filter and small-fragment removal) removed only 0 to 8 pixels: not worth polishing. The model has no outerwear label.
Regeneration: Cloudflare SD 1.5 inpainting (@cf/runwayml/stable-diffusion-v1-5-inpainting) returned a black image in 5 of 8 runs and unrelated or poor output otherwise (my mask design was also flawed). Verdict: not usable. FLUX.2 klein 4B (@cf/black-forest-labs/flux-2-klein-4b, multipart form with input_image_0, input_image_1, width, height, prompt): with only a cutout it invented wrong garments (trousers became shorts, skirt became a dress, tee became a hoodie). With the full photo plus the cutout plus the garment word, the denim jacket came back faithful (it invented a small neck label) and trousers were plausible but greyer than in the photo. The blue tee failed: the cutout was under 64 px ("width must be at least 64 pixels") and a separate run was blocked by Cloudflare's content filter (possible false positive). Edits took about 5 to 14 s.
Pricing facts seen in docs: Workers AI free allowance 10,000 neurons per day, then $0.011 per 1,000 neurons. klein-4B unit price $0.000059 per input 512x512 tile and $0.000287 per output tile. My ESTIMATE is about 31 neurons per 512 edit and about 110 for a 1024 edit (not measured; real usage from the Cloudflare dashboard was never reported).

## 7. Competitor research (sources: app listings, release notes, review summaries; many summaries are AI-generated and some blogs are competitors; I could not open the apps)
- Acloset (closest competitor): Smart Detector takes a mirror selfie or any photo, detects each piece and adds them separately; up to 4 pieces are shown on a preview screen, about 10 seconds per photo; Beautify restores messy shots to store-quality images; a higher-quality Smart Detector Pro exists while the basic detector stays free. Free up to 100 items, paid tiers about $3.99 to $24.99 per month. Reviews: good background removal with manual editing; glitches when adding, crashes in the crop and retouch screen; some want a one-time purchase; AI outfit suggestions can be nonsensical.
- Cal AI: photo-first, results in seconds, a "Fix Results" button for corrections, claimed about 90% accuracy (users say portion size is the weak point). Biggest complaints: the scan itself is behind the paywall, pricing hidden until after setup, trial billing and cancellation or refund trouble. One review says photos are used for model training.
- Whering: add own photos with background removal, or import from retailers or a large product database. Praise for outfit planning; complaints about background removal errors, no manual restore or erase, slow uploads and crashes.
- Indyx and Stylebook: manual, about 2 minutes per item (about 5.5 hours for an average 166-item closet); Indyx can import from email receipts and links; Stylebook is a one-time $4.99. Setup time is the universal pain.
- Lessons: auto-detect from one photo is the differentiator; keep manual correction one tap away; verify-and-reject is a proven pattern; do not paywall the whole core scan; be upfront about price and cancelling.

## 8. Risks and post-build checklist
Addressed AFTER the build (my decision): (1) licence of the parsing model is unresolved (model page header says MIT, README says WTFPL, plus the training dataset terms); (2) the Cloudflare free allowance is a shared daily pool (also used by the wishlist preview route), fine for testing, not for users; (3) update the privacy page: photos go to Groq, Cloudflare and whichever server host is chosen (the current page says only cropped items, not faces, are uploaded).
Other risks: the parser misses unusual garments and layers (build a 15 to 20 photo test set and measure the accept rate); colour drift and invented details in rebuilt images; content-filter false positives; in-browser inference is too slow; server host and cost unknown; free monthly cap number undecided.

## 9. Build order (OLD; superseded by section 14)
1. Extend the analysis fields (category, colour, pattern, visibility, confidence). Read src/app/api/outfit-check/route.ts and its consumers first.
2. Research server hosting for the cutout model (price, speed, licence).
3. Cutout pipeline and the test set.
4. Review slides UI on the free path first with real cutouts.
5. Premium rebuild with reject reasons, retries and the colour check.
6. Plans, quotas, paywall, privacy page.

## 10. Unconfirmed or open
- tsc exit codes were NOT seen for: seg cleanup patch, regen test patch, edit test patch, edit test v2 patch (the dev pages ran in the browser).
- Lasso on the real /scan page: screenshots never seen.
- user_plans SQL: not confirmed run.
- wear_logs has no check that item_id belongs to the user (low severity, unexploitable in practice, harden before launch).
- npm run build (ESLint) status not rechecked this session.
- Older backlog: re-crop from the item sheet for old default-cropped items, account deletion (service-role route), cream palette for try-on and admin pages, fuzzy repeat-garment matching, per-user currency, wiring the scan page to the store's scan slice, PWA manifest, deployment, payments or paywall provider undecided.

## 11. Files added or changed in the 2026-11-07/08 sessions
Added: src/lib/premium.ts (usePremium; reads user_plans; NEXT_PUBLIC_DEV_PREMIUM override). Dev-only pages, 404 in production: src/app/dev/seg, src/app/dev/regen, src/app/dev/edit. Dev-only routes, 404 in production: src/app/api/dev-regen/route.ts, src/app/api/dev-edit/route.ts. Gitignored local assets: public/models/segformer_b2_clothes_q.onnx, public/ort/ (ort.wasm.min.js, ort-wasm-simd-threaded.wasm, ort-wasm-simd-threaded.mjs).
Changed: src/app/scan/page.tsx (crop editor rewritten with correct image-frame math, pointer capture, lasso mode, crop-flow polish), src/lib/saveOutfit.ts (lasso points through crop), src/app/(main)/outfits/page.tsx (wearLook now logs only owned ready pieces, local-date worn_on), .gitignore (build.log, dev.log, public/models/, public/ort/).
Verified earlier: saved_outfits and wear_logs RLS policies (own-rows only).

## 12. Snapshot commits (revert with git reset --hard <sha>)
e14b6d9 before wearLook fix; a249558 before crop editor fix; cdf500f before scan crop flow polish; fe46e81 before premium helper; dcc287a before lasso; 8142ecc before making lasso free; 3e4cccb before seg test cleanup. Later snapshots were printed in the terminal at the time.

## 13. Features driving the design (decided 2026-11-08)
Why pieces must be separated and individually usable (the owner's reasons).

A. "Scan what I wore today" (wear logging without duplicates)
- The user scans what they are wearing. Pieces that already exist in the closet are NOT saved again: a wear is logged for the matched closet item instead (wear_logs row; all wears from one scan share one outfit_id). Only genuinely new pieces go through the verify-and-save flow.
- Why: duplicates split wear counts (1+1 instead of 2) and corrupt cost-per-wear, most-worn, versatility and the Outfit Builder's history. It also removes redundancy in the closet.
- The scan still returns the harmony score plus ONE add-on suggestion chosen from the user's OWN closet (a piece they own, did not wear, that would improve the look). Never a purchase suggestion in this flow.
- Example: navy blazer and white tee (both owned) plus new loafers (not owned). Blazer and tee show "Already in your closet" with the saved picture and only log a wear. The loafers appear as a new piece to verify and save. One add-on slide (for example a belt from the closet) with a one-line reason.
- Today's code: lib/saveOutfit.ts splitKnown() matches by EXACT normalised name only. It needs the richer matching in section 16.

B. "What should I wear?" stylist (THE MOST IMPORTANT FEATURE)
- The user states the occasion and vibe in text or voice ("my friend's party", "prom", "I want to look like A, B, C"). The AI picks pieces from the user's real closet only and shows EACH PIECE IN ITS OWN SLIDE (one slide per item: cutout, name, one-line reason).
- The user can object to a combination ("I don't like A with C"). The AI re-integrates a new combination WITHOUT removing the pieces the user did not mention.
- Mechanism: the app keeps state per piece: kept, swap, or banned-with-another-piece. The AI fills only the slots that must change. The SERVER rejects any answer that changes a kept piece or reuses a banned pair, and retries.
- If the closet cannot do the job (for example no formal shoes for prom) it says so. It never invents pieces. It may point to the existing gap-suggestion feature.
- "Look like A, B, C" references are treated as vibe words only; the AI has no reference photos.
- Avoid combinations worn recently (reuse the wear_logs logic already in /api/outfit-builder).
- Build on /api/outfit-builder, which already validates ids against the real closet and uses profile preferences and wear history.

C. Voice UI (REQUIRED for the stylist)
- See section 18. Every action (tap or voice) must be one shared command so voice is a thin layer.

D. Monetisation recap (section 4): free users get AI detection and cutouts with a monthly cap; premium gets AI-rebuilt images, retries and more scans. DEFAULT for stylist and voice (owner has not answered yet): available to everyone with a daily request cap, because speech-to-text is very cheap. Revisit.

E. Principles from the owner
- Verify before saving; rejecting makes the AI reconsider.
- Premium closet images are AI-rebuilt only AFTER the owner approves them; keep the real cutout too.
- Manual box and lasso are always free.
- Before any feature or UI/UX proposal, research how fashion apps and Cal AI do it plus user reviews, explain it elaborately, then propose.

## 14. Current build order (supersedes section 9)
Status key: [ ] not started, [~] written but unverified, [x] verified.
1. [x] Step 1: /api/outfit-check returns `pieces` (spec in section 15). VERIFIED 2026-11-08: tsc exit 0 and two real scans, finish_reason stop, 478 and 638 completion tokens of 1000.
2. [~] "Already in your closet" matching plus the add-on suggestion (sections 13A and 16): patch 2a written (matcher lib plus dev-only readout on /scan, not wired to saving); tsc 0 but NOT yet seen working in the browser. See section 21.
3. [ ] Stylist v1, text only: per-item slides, keep/swap/ban, server-side validation (sections 13B and 17).
4. [ ] Voice layer on the stylist (sections 13C and 18).
5. [ ] Tag backfill for the existing ready closet items (formality, season, pattern, colours).
6. [ ] Server hosting research, cutout pipeline and a 15 to 20 photo test set, then the review slides (sections 5, 6, 8). Items saved with the default 80% crop look bad in slides until this and the re-crop work are done.
7. [ ] Premium rebuild (FLUX.2 klein), reject reasons, retries, colour check.
8. [ ] Plans, quotas, paywall, server-side enforcement, privacy page, and the post-build risks in section 8.

## 15. Step 1 spec: `pieces` in /api/outfit-check
Observed before the change (route read in full on 2026-11-08): Groq model qwen/qwen3.8-27b, response_format json_object (the schema is only described inside the prompt, not enforced), max_tokens 800 with a comment about a 1000 output-token limit (NOT verified), a normalizeResult() that repairs off shapes, <think> tag stripping, and a strict isOutfitCheckResult() guard. Consumers of the reply: src/app/scan/page.tsx (its own OutfitCheckResult type, requires detected_items as strings), src/app/(main)/dashboard/page.tsx (scans.detected_items, first 3 chips), lib/saveOutfit.ts (writes scans.detected_items as [{name}]).
Change: the model now returns `pieces` (max 6). Each piece has: name, category (top, bottom, outerwear, dress, shoes, bag, accessory, other), colors (1 or 2 plain names), pattern (solid, striped, checked, floral, graphic, textured, other), formality (casual, smart_casual, formal, athletic, lounge), season (all, warm, cool), visibility (full, partial, hidden), covered_by (only when not full), confidence (0 to 1).
Back-compat: detected_items is derived from the piece names. If the model returns no valid pieces, detected_items falls back to whatever the model returned. Nothing that reads detected_items changes. The scan page type does not know about `pieces` yet (it ignores the extra field).
max_tokens raised from 800 to 1000. RISK: a truncated reply makes the whole scan fail ("invalid format"). In dev the route logs finish_reason and usage; finish_reason "length" means truncated. If it appears, shorten the prompt or fields, or lower the piece cap, before raising max_tokens further.
How to verify: run npm run dev, scan 2 or 3 outfits, read the terminal lines "[outfit-check] finish_reason ... usage ..." and "[outfit-check] pieces: ...".
Not yet used anywhere: the new data is only logged. Section 16 consumes it next.

## 16. Matching spec ("already in your closet")
- Inputs: the scan's `pieces` and the closet items (ready, not deleted) with attrs.colors, category and tags. Existing items lack formality, season and pattern until the tag backfill.
- Category must match (hard filter), then score colour overlap, pattern, name-token similarity and formality closeness. Optional later: compare cutout image embeddings.
- Confident match: auto-match, show "Already in your closet" with a "not this one" button. Two close candidates: ask the user which one. No candidate: treat as new.
- A wrong match logs a wear on the wrong item, so every match must be reversible before saving. Never auto-merge items.
- Rules: one wear per piece per day; one outfit_id per scan; the scan date is today until a "worn on" date is added.
- Add-on pick: choose from owned pieces not worn in this scan that fill a missing category (outerwear, belt, shoes, accessory) with compatible formality. Validate the id server-side and give a one-line reason.

## 17. Stylist engine spec
- Request: the user's text; the previous outfit; kept item ids; banned pairs; rejected item ids.
- Response: slots (top, bottom, outerwear, shoes, accessory), each with an item_id and a short reason, plus a note when the closet cannot cover a slot.
- Server validates every id against the user's ready closet, enforces the kept and banned rules, avoids recent combinations, caps retries, and falls back with an honest message.
- UI: horizontal one-slide-per-item; each slide has keep and swap controls; a "wear this" action (logs wears, existing) and "save look" (existing saved_outfits table).
- Closet items need richer tags (section 14, item 5).

## 18. Voice spec
- Push-to-talk first. Record audio in the browser, send it to a server route, transcribe, SHOW the transcript for correction, then run the same stylist request. Text input is always available.
- All actions are shared commands: new look, swap <slot or item>, keep <item>, ban <pair>, next, wear this, save. Voice only maps speech to these commands.
- Speech-to-text: Groq Whisper (whisper-large-v3-turbo, about $0.04 per audio hour, 10 second minimum billing per request; large-v3 about $0.111 per hour). By arithmetic one 10 second command is about $0.00011. Free-tier limits quoted by third parties: 20 requests per minute, 2,000 per day, 7,200 audio seconds per hour, 25 MB uploads, shared by ALL users, so fine for testing only.
- Spoken replies: browser speech synthesis is free but untested on phones. Groq text-to-speech (Orpheus English, preview) is about $22 per million characters, roughly 0.7 cent per 300-character reply.
- Untested: which recording formats phones produce and whether Groq accepts them; accuracy on Ugandan-accented English. Do not store audio. Disclose it in the privacy page. The microphone needs HTTPS (localhost is fine).

## 19. Research summary (2026-11-08; sources are store listings, release notes, review roundups and blogs; many are machine-written or from competitors; the apps were not opened)
- Acloset: AI stylist chat ("what should I wear today?", "does this match?"), four stylist personalities, daily suggestions from weather and schedule. https://mwm.ai/apps/acloset-ai-fashion-assistant/1542311809 and https://www.acloset.app/announcements/6-1-0-update-news-696503
- Whering "Dress Me": shows outfit combinations one at a time to accept or reject, like a dating app; wear tracking and weather suggestions. https://aicentral.substack.com/p/your-personal-ai-stylist and https://www.wearview.co/blog/best-ai-fashion-stylist-apps
- Alta: generates outfits for any event from the closet; "ask for outfits with that specific jacket"; reviewers like new combinations from owned clothes; recommendations improve only once much of the closet is digitised. https://apps.apple.com/gb/app/id6481705400 and the WearView roundup above.
- Fits: chat can rate an outfit, show similar clothes you own from a photo, find missing items; free with a daily message limit. https://www.fits-app.com/knowledge/chat-with-ai-stylist
- Get Outfit: dislike items to personalise. AyaVogue and StyleAI Dress Better: free daily or single use, unlimited on premium.
- Voice in fashion apps is rare: Google Assistant and Alexa stylists (StyleHacks, Able Style) and one tool advertising a voice agent. No user reviews of voice in a closet app were found, so user reaction is unknown. https://fashionunited.uk/news/retail/voice-controlled-style-tool-stylehacks-launches-for-mobile/2019022141707
- Not found: any app that pins some pieces and swaps others in a combination, or that logs wears automatically from a photo. This may be a real gap or just unseen.
- Groq pricing sources: https://console.groq.com/docs/speech-to-text and https://www.developersdigest.tech/models/speech/groq and https://spokenly.app/blog/free-speech-to-text-apis

## 20. Open questions and defaults
- Voice and stylist: free with a daily cap (default) or premium only? Owner has not decided.
- The free monthly cap number for AI detection depends on real cost per scan (hosting not chosen; neuron usage never measured).
- Real Cloudflare neuron usage per edit has never been reported; read the Workers AI usage in the Cloudflare dashboard.
- Post-build risks (owner's decision to handle after the build): the parsing-model licence (MIT vs WTFPL plus dataset terms), the shared Cloudflare free allowance, the privacy page update (Groq, Cloudflare, voice audio, chosen server host).

## 21. STATUS AT THE END OF SESSION 2026-11-08 (read this first)
- Step 1 VERIFIED: tsc exit code 0 and two real scans. finish_reason was stop with 478 and 638 completion tokens (max_tokens 1000), 3 and 5 pieces returned, attributes sensible (denim jacket outerwear; tee and trousers marked partial, covered by the jacket). One oddity: white sneakers got covered_by "sway of fabric" at confidence 0.7. Prompt tokens were about 2600 per scan.
- Patch 2a WRITTEN (tsc must be 0 for it to have been committed; it has NOT yet been seen working in the browser):
  - src/lib/pieces.ts (new): ScanPiece type, scorePiece, matchPiece (decision auto, ask or new), describeMatch, suggestAddOn (rule-based, no AI-written reason yet).
  - src/lib/saveOutfit.ts: newly saved items carry the analysed piece in attrs.piece (jsonb in the items table). Saving and wear logging are unchanged (still exact-name splitKnown).
  - src/app/scan/page.tsx: keeps `pieces` from the analysis per detected item; DEV-ONLY readout (hidden in production): a line under each piece tile like "ASK: Denim jacket 0.78" and an "Add-on: <item>" next to the "Pieces identified" heading. It reads the closet through useClosetItems and ensureHydrated.
- Untested defaults in pieces.ts: AUTO_SCORE 0.92, AUTO_MARGIN 0.12, ASK_SCORE 0.55, score weights (category 0.25 hard filter, colour families 0.35, descriptive words 0.3, pattern 0.05, formality 0.05). Tune them from the readout.
- Known limits: two similar pieces (for example two white tees) cannot be told apart without comparing images; items saved before patch 2a have no attrs.piece and no stored category (the items.category column is not written for scan items), so they match on name words and the dominant colour only.
- TO VERIFY NEXT: (1) the tsc exit code and verify lines printed by patch 2a; (2) screenshots of the /scan results screen showing the dev lines for two scans: one outfit made of pieces already in the closet, one with new pieces. Judge whether auto, ask and new decisions are right.
- THEN: (a) tune the thresholds; (b) before any UI, present the research (section 19) and UI options for the real flow: "Already in your closet" badge with a "not this one" button, the ask variant ("Is this your navy blazer?"), one wear per piece per day, and the add-on slide with an AI-written reason; (c) change saving so matched pieces log a wear by item id instead of the exact-name splitKnown; (d) then stylist v1, voice, tag backfill, cutout pipeline, premium rebuild (section 14).

## 22. HOW TO START A NEW CHAT WITH THIS PROJECT
Paste this whole file, then say: "Continue the Style AI project from these notes (2026-11-08). Obey section 2 and the research-first rule. Read sections 13 to 22 first. First reply: confirm the rules and the current state in 3 lines, then wait for me to paste the output of patch 2a (verify lines, tsc exit code, and screenshots of the dev match readout)."
The owner works only in Windows PowerShell 5.1, wants one pasteable script per change, terse replies, and never to be told to rest.
