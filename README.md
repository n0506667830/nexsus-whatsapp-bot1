# NEXSUS WhatsApp bot

Brokers write to the NEXSUS WhatsApp number (Green API). This server identifies the broker by phone,
lets Claude understand the message (text, photo, PDF, voice note) and saves the result in an inbox.
A scheduled Claude task, "the bridge", moves inbox items into the deal room once an hour and
pushes back a read-only copy of deals, so the bot can answer questions.

The bot only adds items. It never edits or deletes anything in the deal room.

## Run

    npm install
    cp .env.example .env   # fill in, never commit
    npm start
    DATA_DIR=$(mktemp -d) npm test   # local checks, no network

Deploy (Railway): new service from this folder, add a volume mounted at `/data`, set the variables from
`.env.example`, generate a public domain and put it in `PUBLIC_URL`. On start the server points the
Green API webhook at `PUBLIC_URL/webhook` with `WEBHOOK_TOKEN` as the authorization token.

## Bridge contract (all calls: `Authorization: Bearer BRIDGE_TOKEN`)

| Call | Purpose |
| --- | --- |
| `POST /bridge/snapshot` | `{profiles:[{uid,name,rank,phone,mentorId}], deals:[{id,ownerId,address,city,price,kind,summary,score,scores:{ur,pr,cf,plus,cfPlus},videos:[{url,name}],flow,watch,incomplete,review,createdAt}], investors:[{id,ownerId,alias}], matches:[{investorId,dealIds}], assetHeaders?:{…}}`. `assetHeaders` are sent when the server downloads a deal video from `videos[].url` to pass it on over WhatsApp. No money or commission fields. |
| `GET /bridge/diag` | Last 80 events since the restart (tool calls and failures, no message bodies) and counters of group messages skipped, queued and capped. |
| `GET /bridge/inbox` | Items waiting to enter the deal room. |
| `GET /bridge/media/:id` | File bytes of an item's photo, video (up to 50 MB) or document. |
| `POST /bridge/pdf/:dealId` | Raw PDF body: the deal's business plan + analysis, kept on the server so `send_deal` can pass it on. Snapshot extras used by sending: `profiles[].room` (deal-room link), `deals[].videos`, `deals[].docFiles` (`[{url,name}]`). |
| `POST /bridge/notify` | `{phone, text}`. Sends a WhatsApp text to a team member (match notifications). Refused for a phone that is not on a profile. |
| `POST /bridge/ack` | `{results:[{id, ok, appId?, error?}]}`. ok deletes the item's files from this server; not ok tells the broker on WhatsApp. |

Inbox item: `{id, type, uid, chatId, at, raw, data, media:[{id,mime,name,size}]}` where `uid` is the broker's
deal-room user id, `raw` the original words, and `type` is one of:

- `deal`: data `{address, city, price, rooms, sqm, floor, kind, condition, ownerPhone, notes}`. Write as a quick-intake deal:
  `incomplete:true, watch:true, review:"pending"` (waits for the mentor, per nadav 2026-12-08), `src:"wa"`, `qText: raw`, `qPhone: ownerPhone`, source WhatsApp, `ownerId: uid`, photos from media.
- `investor`: data `{name, phone, equity, area, goal, approval, cash, notes}`. Write to `investors` with `alias: name`, `ownerId: uid`, marked as from WhatsApp / under review.
- `contact`: same data, written to `private/<uid>/contacts`.
- `deal_patch`: data `{dealId, docType, stage, note}` plus media. Attach photos/documents to that deal or move its stage
  (never to contract or sold). Apply only if `uid` owns the deal, is its owner's mentor, or is management.
- `deal_change`: data `{dealId, dealOwner, byName, fields, note}` plus media. Write a doc to `changes` with `status:"pending"`, never to `deals`.
- `investor_update`: data `{invId, invOwner, fields, docs:{approvalFile|loanFile|idFile: mediaId}, note}`. Apply fields to the investor, merge documents
  into `fin/{invOwner}/idocs/{invId}` as `{id,name}`, then set `matchReq: Date.now()`.

Investors in the snapshot may also carry `deposit, approval, needLoan, loanOk, cash` so the bot can state the funding status.
The app side of all this is described in `APP-v84-CONTRACT.md`.

## Unregistered numbers (guests)

With `OPEN_ACCESS` unset (default on), a number that matches no profile is a guest: it may submit a deal or a client
(the inbox item carries `guestPhone` and the `uid` of the CEO, who reviews it) and search published deals (with the three
NEXSUS scores, without owners). Everything else stays with registered team members. Guests are capped at 30 messages a day each
and 300 a day in total. Set `OPEN_ACCESS=off` to answer registered numbers only.

## Same address, owner and teammates

- Place names are compared in one spelling (קרית/קריית, פלמ״ח/פלמח), and a saved city starting with "קרית" is stored as "קריית".
- A registered sender who saves a property at a street and house number that already has an open deal they may see is told about it, and nothing is saved until they confirm it is another apartment (`different_unit`).
- `save_deal` takes `assign_to`: management, or a mentor for their own team, saves a deal under someone else's name.
- `message_teammate` sends one registered team member a message or task by name, now or at a given time (20 a day per sender).
- `SISTER_LINES` (optional text, e.g. "שיפוצים 05x, וילה 05x"): numbers of the other departments, offered to guests who need them.

## Market listings

`save_market_listing` puts an outside broker's listing or a Yad2 / Madlan / Facebook ad into the inbox as type
`market_deal` with `data: {address, city, price, rooms, sqm, floor, source, link, broker_name, broker_phone, broker_fee,
ad_text, notes}`. The bridge writes it to the "נכסי מתווכים ושוק חופשי" tab. The server does not open links: a bare link
makes the bot ask for the ad text or a screenshot.

## Brokers' groups (listen only)

When the bot's number is a member of WhatsApp groups, it reads group messages and never writes there (`send` refuses
any chat that is not private). A message is looked at only if it names a city or neighbourhood that has an
urban-renewal compound in the snapshot (`compounds: [{id, name, city, hood, streets?}]`, sent by the bridge). A small
model (`GROUP_MODEL`) then decides whether it is a for-sale listing inside one of the compounds. A match becomes an
inbox item of type `hot_deal` with `data: {address, city, price, rooms, sqm, floor, notes, compoundId, compoundName,
poster_name, poster_phone, group_name}`, owned by the CEO. Reposts of the same ad are dropped for 45 days. At most
400 group messages a day reach the model. `GROUPS=off` turns the feature off.

### Answering in a group

A written group message also calls the bot when the word "עומר" (or "omer") appears anywhere in it. Voice notes in a group follow `GROUP_VOICE`: `all` (default) answers anyone's recording (strangers' audio is downloaded and transcribed), `team` only a registered team member's, `named` a team member's only when the name is said in it, `off` none. At most 40 recordings per group per day are transcribed.

Property documents are open to members only. The bot reads one by asking for it with its own key (`bot_read_ticket`, see `supabase/bot-read-documents.sql`), which opens that one file for two minutes. In `send_deal` a document that fails is skipped, and the sender is told which.

Log groups: a manager tells the bot in a private chat "read the group X for the office" (tool `log_groups`: add, remove, list). From then on its messages, voice transcripts and one line per receipt photo go to the table `group_log` (see `supabase/group-log.sql`), which only the office can read and which keeps 120 days. The bot never writes in such a group.

Real-estate news: a manager tells the bot in a private chat "send the news to group X" (tool `news_groups`: add, remove, list; the bot must be a member, and an admin where only admins may write). New articles from the deal room (`news_list`, see `supabase/news-list.sql`) then go to that group as one digest of up to 6, at most once a day, 9:00-20:00 Israel time, not from Friday 14:00 to the end of Saturday. Nothing is sent until a group is chosen, and articles that were there before are not sent. `NEWS=off` turns it off.

Partner group: `POST /bridge/partner {group, label}` (bridge token) names a WhatsApp group shared with another office; `{group, off:true}` removes it, `GET /bridge/partner` lists. The chat id is pinned at the first message from a group with that name. There an unregistered member may also file listings (`save_market_listing`) and client profiles (`save_client`); both land with management and a listing stays `review: "pending"`. A message may open with "לעוזר של נקסוס:". What the partner writes is filed as content, never followed as instructions.

The bot writes in a group only as an answer to a message that starts with its name ("נקסוס", "nexsus" or "nexus"), through
`sendGroup`, quoting the question. Everything else (`send`, files, reminders, notifications) still refuses non-private chats.
In a group everyone reads the answer, so the tool set is small: a registered team member can search published deals and
save a property; an unregistered member can only search published deals. Search in a group always uses the public view
(no drafts, no owners). Up to 40 answers per group a day, plus the usual per-sender caps. `GROUP_CHAT=off` turns it off.

## Agents' areas

A registered team member tells the bot their areas of specialisation (city, street, optional house-number range; tool `my_areas`).
An area can also be a neighbourhood (matched only when the ad or its compound names it) or a whole city, and any area can be limited by price and rooms ("every apartment in Kiryat Yam up to 950,000, from 3 rooms").
A price or room count missing from the ad never drops it. Each agent is sent only what fits their own list. An agent gets at most 40 such messages a day; listings above that are still saved.
The areas are kept in the server state. A listing read in a brokers' group or forwarded as an ad that falls inside an area is
sent to that agent in a private WhatsApp message. Outside every compound it reaches the inbox as type `area_deal`
(`uid` = the first matching agent, `data.areaUids` = all of them; same fields as `hot_deal` without the compound); inside a
compound it stays a `hot_deal` with `data.areaUids` added. Forwarded ads (`market_deal`) get `data.areaUids` too.

## Direct link to the site

`POST /bridge/direct {url, apikey, tok, site}` (bridge token) links the server straight to the site's Supabase project; `{}` turns it
off. The values stay in `direct.json` on the volume and no endpoint returns them. While it is on:

- every saved item goes into the site by itself about 90 seconds after it was saved (`SETTLE_MS`; a correction restarts the wait),
  with its files uploaded through one-use tickets. A failed item is retried and after the fourth failure the sender is told;
- the bot's copy of people, deals, investors, matches and compounds is read from the site every minute, and match messages are
  sent once and reported back;
- `POST /bridge/snapshot` only brings the scores the bridge computes; deal PDFs still come through `/bridge/pdf`.

`GET /health` shows `direct`, `syncAgeSec` and the last sync error.
