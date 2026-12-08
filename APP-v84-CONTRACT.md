# Deal room app v84: what the bot and bridge should write (2026-12-08)

nadav's spec of 2026-12-08 replaces the 2026-12-04 "no approval step" decision. WhatsApp deals are now drafts that wait for the mentor.

## 1. New deals
Write deals as before (incomplete:true, watch:true, src:"wa", qText, qPhone, ownerId), but with **review:"pending"** instead of "ok".
The mentor either approves the deal in the app (review:"ok", reviewBy, reviewByUid, reviewAt) or returns it for a fix (review:"fix", reviewNote).
Bot wording: "נשמר כטיוטה למעקב וממתין לאישור המנטור. שום דבר לא מתפרסם."

## 2. Price or plan changes on an existing deal
Never write the change to `deals`. Create a doc in collection **`changes`**:
`{dealId, dealOwner, by:uid, byName, src:"wa", raw, note, files:[{id,name,type}], fields:{price, rent, s1p, s1m, ...}, status:"pending", createdAt}`
- `fields` keys must be deal form keys. The app ignores any unknown key.
- `files` are artifact asset ids.

The approved data stays in use until the mentor approves. On approval the app does three things:
- applies the fields to the deal;
- adds a `changeLog` entry {at, byName, okBy, okByName, fields, before};
- marks the change `status:"ok"` with decidedBy and decidedAt.

A rejected change gets `status:"rejected"`.

## 3. Investor updates (applied directly)
Apply them only when the sender owns the investor, is the owner's mentor, or is management.

Fields:
- Deposit: deposit, depositAt
- Mortgage approval in principle: approval, approvalAt, approvalBank, approvalAmt
- Complementary loan: needLoan (the investor also needs one), loanOk, loanAt, loanAmt, loanBank, loanYears, loanPay
- equity

Dates are YYYY-MM-DD.

Documents go to `fin/{ownerId}/idocs/{invId}`, a doc with approvalFile, loanFile and idFile, each `{id,name}`. Merge with what is already there.

After an update, set `matchReq: Date.now()` on the investor. The app runs the match check the next time the owner, their mentor or management opens it, then clears the field.

Funding counts as ready when `cash`, or when `approval && (!needLoan || loanOk)`. A mortgage approval alone, while needLoan is set, leaves funding pending.

## 4. Matches and WhatsApp notifications
The app creates one doc per deal and investor pair in **`matches`**, with id `${dealId}__${invId}`:
`{dealId, invId, dealOwner, invOwner, place, alias, why[], reason, status:"open", createdAt, toSend:true, notify:{deal:{uid,status,text,tries}, inv:{uid,status,text,tries}}}`

- `status` is one of pending, sent, failed or skip. Skip means the same broker owns both sides, so only one message goes out.
- `text` is ready to send and already ends with the app link `#m-<id>`.

Bridge, every run:
1. Query matches where `toSend == true`.
2. For each side whose status is `pending`, take `profiles/{uid}.phone` and send the text through a new server endpoint, for example `POST /bridge/notify {phone, text}`.
3. Write `status:"sent"` with `at`, or `status:"failed"` with `err` and `tries+1`.
4. Set `toSend:false` once no side is pending.

The "שליחה חוזרת" button in the app sets only the failed side back to pending, with toSend:true.

## 5. Bot behaviour
Ask one focused question when a missing detail changes the action, such as the house number or which investor. Dedup by idMessage already exists.
