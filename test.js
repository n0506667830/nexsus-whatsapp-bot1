// Local checks with Green API and Claude replaced by fakes. Run: DATA_DIR=$(mktemp -d) node test.js
import assert from "node:assert/strict";
import http from "node:http";
process.env.GREEN_ID_INSTANCE = "111"; process.env.GREEN_API_URL = "https://example.invalid"; process.env.GREEN_API_TOKEN = "t";
process.env.WEBHOOK_TOKEN = "hook-secret"; process.env.BRIDGE_TOKEN = "bridge-secret"; process.env.DEBOUNCE_MS = "30"; process.env.CLAUDE_FALLBACKS = "off";
const s = await import("./server.js");
const sent = []; s.io.send = async (c, m) => { sent.push([c, m]); };
s.io.download = async () => Buffer.from("fakejpeg"); s.io.transcribe = async () => "דירה ברחוב הגפן 4 נשר מיליון שקל";
let script = []; const calls = [];
s.io.claude = { messages: { create: async (req) => { calls.push(req); return script.shift(); } } };
const srv = http.createServer(s.handle).listen(0); const base = "http://127.0.0.1:" + srv.address().port;
const post = (p, b, tok) => fetch(base + p, { method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: JSON.stringify(b) });
const get = (p, tok) => fetch(base + p, { headers: { authorization: "Bearer " + tok } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hook = (phone, messageData, id) => ({ typeWebhook: "incomingMessageReceived", instanceData: { idInstance: 111 }, idMessage: id, senderData: { chatId: phone + "@c.us" }, messageData });
const text = (t) => ({ typeMessage: "textMessage", textMessageData: { textMessage: t } });

// auth
assert.equal((await post("/webhook", {}, "wrong")).status, 401);
assert.equal((await get("/bridge/inbox", "hook-secret")).status, 401);
assert.equal((await get("/bridge/inbox", "")).status, 401);

// snapshot from the bridge
const snap = { profiles: [{ uid: "u1", name: "דני", rank: "ברוקר", phone: "050-1112233", mentorId: "u2" }, { uid: "u2", name: "אוהד", rank: "מנטור", phone: "+972 52 2223344" }, { uid: "u3", name: "רון", rank: "ברוקר", phone: "0543334455" }, { uid: "u9", name: "נדב", rank: "מנכ״ל", phone: "0509998877" }],
  deals: [{ id: "d1", ownerId: "u1", address: "אצ״ל 23", city: "טירת כרמל", price: 1150000, flow: "first", createdAt: Date.now() }, { id: "d2", ownerId: "u3", address: "הנשיא 5", city: "חיפה", price: 900000, watch: true, flow: "first" }, { id: "d3", ownerId: "u3", address: "הרצל 10", city: "חיפה", price: 1300000, review: "pending", flow: "first" }],
  investors: [{ id: "i1", ownerId: "u1", alias: "משה כ" }, { id: "i2", ownerId: "u3", alias: "יעל ר" }], matches: [{ investorId: "i1", dealIds: ["d1", "d2"] }] };
assert.equal((await (await post("/bridge/snapshot", snap, "bridge-secret")).json()).brokersWithPhone, 4);

// permissions
const [u1, u2, u3, u9] = ["972501112233", "972522223344", "972543334455", "972509998877"].map(s.brokerByPhone);
assert.equal(u1.uid, "u1"); assert.equal(s.brokerByPhone("972500000000"), null);
assert.deepEqual(s.visibleDeals(u1).map((d) => d.id), ["d1"]);            // own published deal only; not others' watch/pending
assert.deepEqual(s.visibleDeals(u2).map((d) => d.id), ["d1"]);            // mentor sees team
assert.deepEqual(s.visibleDeals(u3).map((d) => d.id), ["d1", "d2", "d3"]); // owner sees own drafts + published
assert.equal(s.visibleDeals(u9).length, 3);                                // management sees all
assert.deepEqual(s.visibleInvestors(u1).map((i) => i.id), ["i1"]);
assert.deepEqual(s.visibleInvestors(u2).map((i) => i.id), ["i1"]);
assert.equal(s.runTool(u1, "find_matches", { investor: "יעל" }, {}).error !== undefined, true);
assert.deepEqual(s.runTool(u1, "find_matches", { investor: "משה" }, {}).investors[0].deals.map((d) => d.id), ["d1"]); // d2 hidden
assert.ok(s.runTool(u1, "add_to_deal", { deal_id: "d2", note: "x" }, {}).error);
assert.ok(s.runTool(u1, "add_to_deal", { deal_id: "d1", stage: "sold" }, {}).error);

// unregistered number = guest: may submit and see published deals only, lands with the CEO
const gst = s.guestFor("050-0000000");
assert.equal(gst.uid, "u9"); assert.equal(gst.guest, true);
assert.deepEqual(s.visibleDeals(gst).map((d) => d.id), ["d1"]); assert.equal(s.visibleInvestors(gst).length, 0);
assert.ok(s.runTool(gst, "search_investors", { text: "משה" }, {}).error); assert.ok(s.runTool(gst, "find_matches", { investor: "משה" }, {}).error);
// agents' areas: defined in chat, matched in code on street + number range + city, notified privately
{ const u3 = s.brokerByPhone("0543334455"), n0 = sent.length;
  assert.ok(s.runTool(gst, "my_areas", { action: "list" }, {}).error);
  assert.ok(s.runTool(u3, "my_areas", { action: "add", street: "הרצל" }, {}).error);
  assert.deepEqual(s.runTool(u3, "my_areas", { action: "add", city: "חיפה", street: "רחוב הרצל", from_number: 1, to_number: 20 }, {}).areas, ["1. רחוב הרצל 1-20, חיפה"]);
  s.runTool(u3, "my_areas", { action: "add", city: "נשר", street: "הגפן" }, {});
  assert.equal(s.areasFor("הרצל 10", "חיפה").length, 1); assert.equal(s.areasFor("רח' הרצל 10", "חיפה")[0].uid, "u3"); assert.equal(s.areasFor("הרצל 30", "חיפה").length, 0);
  assert.equal(s.areasFor("הרצל 10", "נשר").length, 0); assert.equal(s.areasFor("הגפן 4", "נשר").length, 1); assert.equal(s.areasFor("", "חיפה").length, 0);
  const u1 = s.brokerByPhone("050-1112233"), r = s.runTool(u1, "save_market_listing", { address: "הרצל 10", city: "חיפה", price: 900000, rooms: 3 }, { chatId: "972501112233@c.us", raw: "x" }); assert.ok(r.ok); await wait(20);
  assert.equal(sent.length, n0 + 1); assert.equal(sent.at(-1)[0], "972543334455@c.us"); assert.match(sent.at(-1)[1], /באזור שלך/); assert.deepEqual(s.state.inbox.at(-1).data.areaUids, ["u3"]);
  s.state.inbox.pop(); assert.deepEqual(s.runTool(u3, "my_areas", { action: "remove", number: 2 }, {}).areas.length, 1); sent.length = n0; }
// send a deal or a room link to an outside number: registered team only, real number only, PDF must exist, daily cap
{ const u1 = s.brokerByPhone("050-1112233"), ups = [], ctx = { chatId: "972501112233@c.us" }, n0 = sent.length;
  const realUp = s.io.sendUpload, realFile = s.io.sendFile; s.io.sendUpload = async (...x) => { ups.push(x); }; const files = []; s.io.sendFile = async (...x) => { files.push(x); };
  assert.ok(s.runTool(gst, "send_deal", { deal_id: "d1", to_phone: "0521234567" }, ctx).error);
  assert.ok(s.runTool(u1, "send_deal", { deal_id: "d1", to_phone: "תידר" }, ctx).error);
  assert.match(s.runTool(u1, "send_deal", { deal_id: "d1", to_phone: "0521234567" }, ctx).error, /PDF/);
  assert.equal((await fetch(base + "/bridge/pdf/d1", { method: "POST", headers: { authorization: "Bearer bridge-secret" }, body: "not a pdf" })).status, 400);
  assert.equal((await fetch(base + "/bridge/pdf/d1", { method: "POST", headers: { authorization: "Bearer bridge-secret" }, body: "%PDF-1.4 fake" })).status, 200);
  const d1 = s.visibleDeals(u1).find((x) => x.id === "d1"); d1.videos = [{ url: "https://x.example/v.mp4", name: "v.mp4" }]; d1.docFiles = [{ url: "https://x.example/t.pdf", name: "נסח.pdf" }];
  const r = s.runTool(u1, "send_deal", { deal_id: "d1", to_phone: "052-1234567", to_name: "תידר" }, ctx); assert.equal(r.sent_to, "972521234567"); assert.equal(r.sent.length, 2); await wait(30);
  assert.equal(sent.length, n0 + 1); assert.equal(sent.at(-1)[0], "972521234567@c.us"); assert.match(sent.at(-1)[1], /שלום תידר/); assert.match(sent.at(-1)[1], /דני/); assert.doesNotMatch(sent.at(-1)[1], /אוהד|u1/);
  assert.equal(ups.length, 1); assert.equal(ups[0][0], "972521234567@c.us"); assert.equal(ups[0][2], "application/pdf"); assert.equal(files.length, 1); // video yes, documents only on request
  assert.equal(s.runTool(u1, "send_deal", { deal_id: "d1", to_phone: "0521234567", with_documents: true }, ctx).sent.length, 3); await wait(30); assert.equal(files.length, 3);
  { const sf = s.io.sendFile; sent.length = 0; s.io.sendFile = async (c, u, n, cap) => { if (!/\.mp4$|סרטון/.test(n || "") && cap === "") throw new Error("asset 400"); return sf(c, u, n, cap); }; // one document that fails does not stop the rest, and the sender is told
    s.runTool(u1, "send_deal", { deal_id: "d1", to_phone: "0521234567", with_documents: true }, ctx); await wait(30); assert.ok(sent.some((x) => x[0] === ctx.chatId && /לא יצאו/.test(x[1]))); assert.ok(!sent.some((x) => /נעצרה/.test(x[1]))); s.io.sendFile = sf; }
  assert.ok(s.runTool(u1, "send_deal", { deal_id: "d3", to_phone: "0521234567" }, ctx).error); // someone else's unapproved deal
  assert.ok(s.runTool(u1, "send_room_link", { to_phone: "0521234567" }, ctx).error); u1.room = "https://site.example/#s-abc";
  assert.ok(s.runTool(u1, "send_room_link", { to_phone: "0521234567", to_name: "תידר" }, ctx).ok); await wait(20); assert.match(sent.at(-1)[1], /site\.example\/#s-abc/);
  for (let i = 0; i < 20; i++) s.runTool(u1, "send_room_link", { to_phone: "0521234567" }, ctx); assert.match(s.runTool(u1, "send_room_link", { to_phone: "0521234567" }, ctx).error, /מכסה/);
  await wait(30); delete d1.videos; delete d1.docFiles; delete u1.room; sent.length = n0; s.io.sendUpload = realUp; s.io.sendFile = realFile; }
// a shared contact card reaches the model as text with the number
{ const c = s.parseWebhook(hook("972501112233", { typeMessage: "contactMessage", contactMessage: { displayName: "תידר כהן", vcard: "BEGIN:VCARD\nFN:תידר כהן\nTEL;type=CELL;waid=972521234567:+972 52-123-4567\nEND:VCARD" } }, "c1"));
  assert.match(c.text, /תידר כהן, טלפון \+972521234567/); }
// videos: a guest may get the video of a published deal; the caption has the property only; never to a group
{ const realFetch = globalThis.fetch, seen = []; // the real sendFile: fetches the asset with the snapshot's headers, uploads it to the media host, refuses groups
  globalThis.fetch = async (u, o = {}) => { seen.push([String(u), o]); return String(u).includes("/storage/") ? new Response(Buffer.from("vid"), { headers: { "content-type": "video/mp4" } }) : new Response("{}"); };
  await assert.rejects(s.io.sendFile("120363000@g.us", "https://x.example/storage/v", "v.mp4", "c"), /non-private/);
  await s.io.sendFile("972500000000@c.us", "https://x.example/storage/v", "v.mp4", "c");
  assert.equal(seen.length, 2); assert.match(seen[1][0], /sendFileByUpload/); assert.equal(seen[1][1].body.get("chatId"), "972500000000@c.us"); assert.equal(seen[1][1].body.get("file").size, 3);
  globalThis.fetch = realFetch; }
{ const files = []; s.io.sendFile = async (...x) => { files.push(x); };
  assert.ok(s.runTool(gst, "send_deal_video", { deal_id: "d1" }, { chatId: "972500000000@c.us" }).error); // no video yet
  const d1 = s.visibleDeals(gst)[0]; d1.videos = [{ url: "https://x.example/v.mp4", name: "v.mp4" }, { url: "ftp://bad", name: "b" }];
  assert.equal(s.runTool(gst, "search_deals", {}, {}).deals[0].videos, 2);
  assert.equal(s.runTool(gst, "send_deal_video", { deal_id: "d1" }, { chatId: "972500000000@c.us" }).sending, 1); await wait(20);
  assert.deepEqual(files, [["972500000000@c.us", "https://x.example/v.mp4", "v.mp4", "אצ״ל 23, טירת כרמל"]]);
  assert.ok(s.runTool(gst, "send_deal_video", { deal_id: "d2" }, { chatId: "972500000000@c.us" }).error); // not visible to a guest
  delete d1.videos; }
const gd = s.runTool(gst, "search_deals", {}, {}).deals; assert.equal(gd.length, 1); assert.equal(gd[0].score, undefined); assert.equal(gd[0].ownerId, undefined); assert.equal(gd[0].mine, undefined);
assert.deepEqual(s.dealScores({ scores: { ur: 38, pr: 100, cf: 73, plus: true, cfPlus: false } }), { "התחדשות עירונית": 38, "רווח": "100+", "תזרים": 73 }); assert.equal(s.dealScores({}), undefined);
script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "g1", name: "save_deal", input: { address: "הדקל 1", city: "חיפה" } }] }, { stop_reason: "end_turn", content: [{ type: "text", text: "התקבל" }] }];
await post("/webhook", hook("972500000000", text("יש לי דירה בהדקל 1 חיפה"), "s1"), "hook-secret"); await wait(150);
assert.equal(calls.length, 2); assert.equal(calls[0].tools.length, 5); assert.equal(calls[0].system.length, 2); assert.equal(sent.length, 1);
{ const inbox = (await (await get("/bridge/inbox", "bridge-secret")).json()).items; const it = inbox.find((x) => x.guestPhone === "972500000000"); assert.equal(it.uid, "u9"); assert.equal(it.type, "deal");
  assert.ok(s.runTool(u9, "update_pending_item", { id: it.id, fields: { price: 1 } }, {}).error); assert.ok(s.runTool(gst, "update_pending_item", { id: it.id, fields: { price: 5 } }, {}).ok);
  await post("/bridge/ack", { results: [{ id: it.id, ok: true, appId: "x" }] }, "bridge-secret"); }
calls.length = 0; sent.length = 0;
// groups: silent, filtered, matched to a compound, deduped
{ const gh = (txt, id) => { const g = hook("120363000", text(txt), id); g.senderData = { chatId: "120363000@g.us", chatName: "מתווכי חיפה", sender: "972541234567@c.us", senderName: "יוסי מתווך" }; return g; };
  const res = async (g) => (await (await post("/webhook", g, "hook-secret")).json()).result;
  assert.equal(await res(gh("למכירה ברחוב ברנר 12 חיפה 3 חדרים 1,100,000", "g0")), "group-skip"); // no compounds in the snapshot yet
  await post("/bridge/snapshot", { ...snap, compounds: [{ id: "c1", name: "ברנר 2-18", city: "חיפה", hood: "רמות רמז" }] }, "bridge-secret");
  assert.equal(await res(gh("בוקר טוב לכולם", "g1")), "group-skip"); assert.equal(await res(gh("למכירה דירה יפה ברעננה 3 חדרים 2,000,000", "g2")), "group-skip");
  await post("/bridge/snapshot", { ...snap, compounds: [{ id: "c2", name: "x", city: "קריית ים", hood: "" }, { id: "c3", name: "y", city: "טירת הכרמל", hood: "" }] }, "bridge-secret");
  assert.ok(s.groupWorthReading("למכירה בקרית ים דירת 3 חדרים 900,000")); assert.ok(s.groupWorthReading("למכירה בטירת כרמל דירת 3 חדרים 900,000")); assert.ok(!s.groupWorthReading("למכירה בעכו דירת 3 חדרים 900,000"));
  await post("/bridge/snapshot", { ...snap, compounds: [{ id: "c4", name: "מתחם", city: "חיפה", hood: "", streets: 'ד"ר פייזר 3,4; ניסנבוים 2,4' }] }, "bridge-secret"); // a street alone is enough to read the message
  assert.ok(s.groupWorthReading("למכירה בניסנבוים 4 דירת 3 חדרים 900,000")); assert.ok(s.groupWorthReading("למכירה בדר פייזר 3, 4 חדרים 1,200,000")); assert.ok(!s.groupWorthReading("למכירה בהרצל 4 דירת 3 חדרים 900,000"));
  await post("/bridge/snapshot", { ...snap, compounds: [{ id: "c1", name: "ברנר 2-18", city: "חיפה", hood: "רמות רמז" }] }, "bridge-secret");
  const n0 = calls.length, s0 = sent.length;
  script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "r1", name: "report_listing", input: { is_sale_listing: true, compound_id: "c1", address: "ברנר 12", city: "חיפה", price: 1100000, rooms: 3, contact_phone: "054-1234567" } }] },
            { stop_reason: "tool_use", content: [{ type: "tool_use", id: "r2", name: "report_listing", input: { is_sale_listing: true, compound_id: "c1", address: "ברנר 12", city: "חיפה", price: 1100000, rooms: 3 } }] },
            { stop_reason: "tool_use", content: [{ type: "tool_use", id: "r3", name: "report_listing", input: { is_sale_listing: true, compound_id: "", address: "הגפן 1", city: "חיפה" } }] }];
  assert.equal(await res(gh("למכירה ברחוב ברנר 12 חיפה 3 חדרים 1,100,000 ₪ לפרטים 054-1234567", "g3")), "group-queued");
  assert.equal(await res(gh("שוב: למכירה ברחוב ברנר 12 חיפה 3 חדרים 1,100,000 ₪", "g4")), "group-queued");
  assert.equal(await res(gh("למכירה ברחוב הגפן 1 חיפה 4 חדרים 1,500,000 ₪", "g5")), "group-queued"); await wait(120);
  assert.equal(calls.length - n0, 3); assert.equal(sent.length, s0); // never answers in a group
  assert.equal(calls.at(-1).tools.length, 1); assert.match(calls.at(-1).system[0].text, /c1 \| ברנר 2-18 \| חיפה/);
  const hot = s.state.inbox.filter((x) => x.type === "hot_deal"); assert.equal(hot.length, 1);
  assert.equal(hot[0].uid, "u9"); assert.equal(hot[0].data.compoundId, "c1"); assert.equal(hot[0].data.poster_phone, "0541234567"); assert.equal(hot[0].data.group_name, "מתווכי חיפה"); assert.equal(hot[0].data.poster_name, "יוסי מתווך");
  await post("/bridge/ack", { results: [{ id: hot[0].id, ok: false, error: "x" }] }, "bridge-secret"); await wait(20); assert.equal(sent.length, s0); // a failed group item is not reported to the group
  // outside every compound but inside an agent's area: saved under that agent and sent to them privately, not to the group
  script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "r4", name: "report_listing", input: { is_sale_listing: true, compound_id: "", address: "הרצל 5", city: "חיפה", price: 800000, rooms: 3 } }] }];
  assert.equal(await res(gh("למכירה בהרצל 5 חיפה דירת 3 חדרים 800,000 ₪", "g6")), "group-queued"); await wait(80);
  const ar = s.state.inbox.filter((x) => x.type === "area_deal"); assert.equal(ar.length, 1); assert.equal(ar[0].uid, "u3"); assert.equal(ar[0].data.group_name, "מתווכי חיפה");
  assert.equal(sent.length, s0 + 1); assert.equal(sent.at(-1)[0], "972543334455@c.us"); assert.match(sent.at(-1)[1], /הרצל 5, חיפה/);
  s.state.inbox.splice(s.state.inbox.indexOf(ar[0]), 1); s.state.areas = {};
  // a whole city up to a price: read even with no compound there, saved and sent only when it fits
  { const u3b = s.brokerByPhone("054-3334455"), r = s.runTool(u3b, "my_areas", { action: "add", city: "קרית אתא", max_price: 950000, min_rooms: 3 }, {}); assert.deepEqual(r.areas, ["1. כל קרית אתא, עד 950,000 ₪, מ-3 חדרים"]);
    const f = (d, c = "קריית אתא") => s.areasFor("", c, d).length;
    assert.equal(f({ price: 900000, rooms: 3 }), 1); assert.equal(f({ price: 950001, rooms: 3 }), 0); assert.equal(f({ price: 900000, rooms: 2 }), 0); assert.equal(f({}), 1); assert.equal(f({ price: 900000, rooms: 3 }, "חיפה"), 0);
    const c0 = sent.length, rep = (id, price) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name: "report_listing", input: { is_sale_listing: true, compound_id: "", address: "סוקולוב 9", city: "קריית אתא", price, rooms: 3 } }] });
    script = [rep("w1", 900000), rep("w2", 1300000)];
    assert.equal(await res(gh("למכירה בקרית אתא סוקולוב 9 דירת 3 חדרים 900,000 ₪", "w1")), "group-queued"); assert.equal(await res(gh("למכירה בקרית אתא סוקולוב 9 דירת 3 חדרים 1,300,000 ₪", "w2")), "group-queued"); await wait(120);
    const w = s.state.inbox.filter((x) => x.type === "area_deal"); assert.equal(w.length, 1); assert.equal(w[0].data.price, 900000); assert.equal(sent.length, c0 + 1); assert.match(sent.at(-1)[1], /כל קרית אתא/);
    s.state.inbox.splice(s.state.inbox.indexOf(w[0]), 1); sent.length = c0; s.state.areas = {};
    // each person gets only their own places: a neighbourhood for one, another neighbourhood for the other
    const u1b = s.brokerByPhone("050-1112233"); assert.deepEqual(s.runTool(u1b, "my_areas", { action: "add", city: "חיפה", neighbourhood: "שכונת נווה שאנן" }, {}).areas, ["1. שכונת נווה שאנן, חיפה"]);
    s.runTool(u3b, "my_areas", { action: "add", city: "חיפה", neighbourhood: "הדר" }, {}); assert.ok(s.groupWorthReading("למכירה בנווה שאנן דירת 3 חדרים 900,000"));
    const who = (d, c = "חיפה") => s.areasFor("", c, d).map((h) => h.uid); assert.deepEqual(who({ neighbourhood: "נווה שאנן" }), ["u1"]); assert.deepEqual(who({ neighbourhood: "הדר הכרמל" }), ["u3"]); assert.deepEqual(who({}), []); assert.deepEqual(who({ neighbourhood: "הדר" }, "נשר"), []);
    script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "h1", name: "report_listing", input: { is_sale_listing: true, compound_id: "", city: "חיפה", neighbourhood: "נווה שאנן", price: 1000000, rooms: 3 } }] }];
    assert.equal(await res(gh("למכירה בנווה שאנן חיפה דירת 3 חדרים 1,000,000 ₪", "h1")), "group-queued"); await wait(120);
    assert.equal(sent.length, c0 + 1); assert.equal(sent.at(-1)[0], "972501112233@c.us"); s.state.inbox.pop(); sent.length = c0; s.state.areas = {}; }
  // addressed by name: the bot answers in the group, quoting the question, with the group tool set and the public view of deals
  const gsent = []; s.io.sendGroup = async (c, m, q) => { gsent.push([c, m, q]); }; const s1 = sent.length;
  const ask = (txt, id, sender) => { const g = gh(txt, id); if (sender) g.senderData.sender = sender + "@c.us"; return g; };
  script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "q1", name: "search_deals", input: { city: "חיפה" } }, { type: "tool_use", id: "q2", name: "search_investors", input: {} }] }, { stop_reason: "end_turn", content: [{ type: "text", text: "אין כרגע עסקאות פתוחות בחיפה." }] }];
  calls.length = 0; assert.equal(await res(ask("נקסוס, מה יש בחיפה?", "g7", "972543334455")), "group-ask"); await wait(120);
  assert.deepEqual(gsent, [["120363000@g.us", "אין כרגע עסקאות פתוחות בחיפה.", "g7"]]); assert.equal(sent.length, s1);
  assert.deepEqual(calls[0].tools.map((x) => x.name).sort(), ["save_deal", "save_market_listing", "search_deals", "update_pending_item"]); assert.match(calls[0].system.at(-1).text, /GROUP/);
  const tr = calls[1].messages.at(-1).content.map((x) => JSON.parse(x.content)); assert.equal(tr[0].total, 0); assert.match(tr[1].error, /פרטי/); // u3's own drafts stay out of a group; other tools are refused
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "שלום" }] }]; calls.length = 0;
  assert.equal(await res(ask("nexsus מה חדש", "g8")), "group-ask"); await wait(120); assert.deepEqual(calls[0].tools.map((x) => x.name), ["search_deals"]); assert.equal(gsent.length, 2); // an unregistered member: search only
  assert.equal(await res(ask("נקסוס", "g9")), "group-ask-empty"); assert.equal(await res(ask("הנקסוס הזה מעולה, ברנר 12 חיפה", "g10")), "group-queued") ; script = [{ stop_reason: "end_turn", content: [] }]; await wait(60);
  assert.equal(gsent.length, 2); assert.equal(sent.length, s1);
  // voice notes in a group: only a team member's, and only when the recording opens with the bot's name
  const voice = (id, sender) => { const g = ask("", id, sender); g.messageData = { typeMessage: "audioMessage", fileMessageData: { downloadUrl: "https://x.invalid/a.ogg", mimeType: "audio/ogg" } }; return g; }, tr0 = s.io.transcribe;
  assert.equal(s.CFG.groupVoice, "all"); s.CFG.groupVoice = "team";
  assert.equal(await res(voice("g11", "972543334455")), "group-skip"); // no transcription key
  s.CFG.transcribeKey = "k"; s.io.transcribe = async () => "נקסוס, מה יש בחיפה"; script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "אין כרגע." }] }]; calls.length = 0;
  assert.equal(await res(voice("g12")), "group-skip"); // not a team member: never transcribed
  assert.equal(await res(voice("g13", "972543334455")), "group-voice"); await wait(150); assert.equal(gsent.length, 3); assert.equal(gsent[2][2], "g13"); assert.match(calls[0].messages.at(-1).content, /מה יש בחיפה/);
  // default mode "team": a team member's recording is answered even with no name in it
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "בסדר." }] }]; s.io.transcribe = async () => "מה חדש בקריית אתא"; assert.equal(await res(voice("g14", "972543334455")), "group-voice"); await wait(150); assert.equal(gsent.length, 4);
  // mode "named": only when the name is said, anywhere in the recording
  s.CFG.groupVoice = "named"; s.io.transcribe = async () => "דיברתי עם הלקוח אתמול"; assert.equal(await res(voice("g15", "972543334455")), "group-voice"); await wait(80); assert.equal(gsent.length, 4);
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "כן." }] }]; s.io.transcribe = async () => "תגיד עומר מה יש בחיפה"; assert.equal(await res(voice("g16", "972543334455")), "group-voice"); await wait(150); assert.equal(gsent.length, 5);
  // mode "all": a stranger's recording is answered too; "off": nobody's
  s.CFG.groupVoice = "all"; script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "כן." }] }]; s.io.transcribe = async () => "מה יש בחיפה"; assert.equal(await res(voice("g17")), "group-voice"); await wait(150); assert.equal(gsent.length, 6);
  s.CFG.groupVoice = "off"; assert.equal(await res(voice("g18", "972543334455")), "group-skip"); s.CFG.groupVoice = "all";
  // "עומר" anywhere in a written group message calls the bot; inside another word it does not
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "כן." }] }]; calls.length = 0; assert.equal(await res(ask("מה יש בחיפה עומר?", "g19", "972543334455")), "group-ask"); await wait(150); assert.equal(gsent.length, 7); assert.match(calls[0].messages.at(-1).content, /מה יש בחיפה עומר/);
  assert.equal(await res(ask("עומר", "g20", "972543334455")), "group-ask-empty"); assert.notEqual(await res(ask("זה בשכונת עומרים ליד הים", "g21", "972543334455")), "group-ask");
  s.io.transcribe = tr0; s.CFG.transcribeKey = ""; delete s.io.sendGroup;
  calls.length = 0; sent.length = 0; }
// wrong instance ignored
const wi = hook("972501112233", text("x"), "w1"); wi.instanceData.idInstance = 999; assert.equal((await (await post("/webhook", wi, "hook-secret")).json()).ignored, true);

// broker: photo + voice note arrive together -> one Claude turn -> deal saved with photo
sent.length = 0;
script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "save_deal", input: { address: "הגפן 4", city: "נשר", price: 1000000, media_ids: [] } }] }, { stop_reason: "end_turn", content: [{ type: "text", text: "קלטתי: הגפן 4 נשר, 1,000,000 ₪. נכנס לעסקאות בבדיקה." }] }];
const origCreate = s.io.claude.messages.create;
s.io.claude.messages.create = async (req) => { const last = req.messages.at(-1); if (last.role === "user" && Array.isArray(last.content) && last.content.some((c) => c.type === "image")) { const id = /תמונה (m_[0-9a-f]+)/.exec(last.content.at(-1).text)[1]; script[0].content[0].input.media_ids = [id, "m_notmine"]; } return origCreate(req); };
await post("/webhook", hook("972501112233", { typeMessage: "imageMessage", fileMessageData: { downloadUrl: "https://x.invalid/a.jpg", mimeType: "image/jpeg", fileName: "a.jpg", caption: "" } }, "b1"), "hook-secret");
await post("/webhook", hook("972501112233", { typeMessage: "audioMessage", fileMessageData: { downloadUrl: "https://x.invalid/a.ogg", mimeType: "audio/ogg" } }, "b2"), "hook-secret");
assert.equal((await (await post("/webhook", hook("972501112233", text("x"), "b2"), "hook-secret")).json()).result, "dup");
await wait(200);
assert.equal(calls.length, 2); assert.equal(sent.length, 1); assert.match(sent[0][1], /הגפן 4/); assert.equal(sent[0][0], "972501112233@c.us");
assert.ok(calls[0].messages[0].content.at(-1).text.includes("תמלול"));
let inbox = (await (await get("/bridge/inbox", "bridge-secret")).json()).items;
assert.equal(inbox.length, 1); assert.equal(inbox[0].type, "deal"); assert.equal(inbox[0].uid, "u1"); assert.equal(inbox[0].media.length, 1); assert.match(inbox[0].raw, /הגפן/);
const mid = inbox[0].media[0].id; assert.equal(await (await get("/bridge/media/" + mid, "bridge-secret")).text(), "fakejpeg");
assert.equal((await get("/bridge/media/..%2Fstate.json", "bridge-secret")).status, 404);

// correction only by the owner, only while pending
assert.ok(s.runTool(u3, "update_pending_item", { id: inbox[0].id, fields: { price: 1 } }, {}).error);
assert.equal(s.runTool(u1, "update_pending_item", { id: inbox[0].id, fields: { price: 1200000, uid: "u9" } }, {}).data.price, 1200000);
assert.equal(s.state.inbox.find((x) => x.id === inbox[0].id).uid, "u1");
// ack removes from inbox and deletes the media
assert.equal((await (await post("/bridge/ack", { results: [{ id: inbox[0].id, ok: true, appId: "dX" }] }, "bridge-secret")).json()).acked, 1);
assert.equal((await (await get("/bridge/inbox", "bridge-secret")).json()).items.length, 0);
assert.equal((await get("/bridge/media/" + mid, "bridge-secret")).status, 404);
assert.ok(s.runTool(u1, "update_pending_item", { id: inbox[0].id, fields: { price: 5 } }, {}).error);

// v84: change requests, investor updates, notify
assert.ok(s.runTool(u1, "request_deal_change", { deal_id: "d2", price: 1 }, {}).error);
assert.ok(s.runTool(u1, "request_deal_change", { deal_id: "d1" }, {}).error);
const ch = s.runTool(u2, "request_deal_change", { deal_id: "d1", price: 1100000, other_fields: { review: "ok", rent: 4000 } }, { chatId: "c" });
assert.deepEqual(ch.requested, { rent: 4000, price: 1100000 });
assert.deepEqual(s.runTool(u1, "search_investors", {}, {}).investors.map((i) => i.id), ["i1"]);
assert.ok(s.runTool(u1, "update_investor", { investor_id: "i2", approval: true }, {}).error);
const up1 = s.runTool(u1, "update_investor", { investor_id: "i1", approval: true, need_loan: true }, { chatId: "c" });
assert.match(up1.funding, /בהמתנה עד אישור ההלוואה/); assert.ok(up1.updated.approvalAt);
const up2 = s.runTool(u1, "update_investor", { investor_id: "i1", approval: true, loan_ok: true, approval_file: "m_notmine" }, { chatId: "c" });
assert.match(up2.funding, /מוכן/); assert.deepEqual(up2.documents, []);
assert.deepEqual((await (await get("/bridge/inbox", "bridge-secret")).json()).items.map((x) => x.type), ["deal_change", "investor_update", "investor_update"]);
sent.length = 0;
assert.equal((await post("/bridge/notify", { phone: "050-1112233", text: "יש לדני לקוח שמתאים לעסקה שלך." }, "bridge-secret")).status, 200);
assert.equal(sent[0][0], "972501112233@c.us");
assert.equal((await post("/bridge/notify", { phone: "0500000000", text: "x" }, "bridge-secret")).status, 400);
assert.equal((await post("/bridge/notify", { phone: "050-1112233", text: "x" }, "wrong")).status, 401);

// reminder
assert.ok(s.runTool(u1, "set_reminder", { when: "2020-01-01 10:00", text: "x" }, { chatId: "c" }).error);
assert.ok(s.runTool(u1, "set_reminder", { when: "2099-01-01 10:00", text: "x" }, { chatId: "c" }).ok);
s.state.reminders[0].at = Date.now() - 1; sent.length = 0; await s.tick(); assert.match(sent[0][1], /תזכורת/); assert.equal(s.state.reminders.length, 0);

// market listing: registered only, link kept only if it is a URL
{ const r = s.runTool(u1, "save_market_listing", { city: "חיפה", address: "הרצל 10", price: 950000, source: "yad2", link: "https://www.yad2.co.il/item/abc", ad_text: "דירת 3 חדרים" }, { chatId: "c", raw: "x" });
  assert.ok(r.ok); const it = s.state.inbox.find((x) => x.id === r.id); assert.equal(it.type, "market_deal"); assert.equal(it.data.link, "https://www.yad2.co.il/item/abc"); assert.equal(it.raw, "דירת 3 חדרים");
  const r2 = s.runTool(u1, "save_market_listing", { city: "חיפה", link: "javascript:alert(1)" }, { chatId: "c", raw: "x" }); assert.equal(s.state.inbox.find((x) => x.id === r2.id).data.link, undefined);
  assert.ok(s.runTool(u1, "save_market_listing", { link: "https://www.yad2.co.il/item/abc" }, { chatId: "c" }).error);
  assert.ok(s.runTool(s.guestFor("050-0000000"), "save_market_listing", { city: "חיפה" }, { chatId: "c" }).error); }
// direct link to the site: items go in by themselves, the bot's data comes from the site, match messages go out once
{ const realFetch = globalThis.fetch, rpc = [], up = []; let fail = ""; for (const x of s.state.inbox) if (x.status === "new") x.status = "done"; // leftovers of the checks above
  const site = { profiles: [{ uid: "u1", name: "דני", rank: "ברוקר", phone: "050-1112233", mentorId: "u2", code: "abc" }, { uid: "u2", name: "אוהד", rank: "מנטור", phone: "0522223344" }, { uid: "ux", name: "חסום", phone: "0500000000" }], blocked: ["ux"],
    deals: [{ id: "d1", ownerId: "u1", address: "אצ״ל 23", city: "טירת כרמל", price: 1150000, docs: { tabu: "a".repeat(32) }, videos: [{ id: "b".repeat(32), name: "v.mp4" }] }], investors: [{ id: "i1", ownerId: "u1", alias: "משה כ" }],
    matches: [{ id: "d1__i1", investorId: "i1", dealIds: ["d1"], toSend: true, notify: { deal: { uid: "u1", status: "pending", text: "נמצאה התאמה" }, inv: { uid: "u2", status: "sent", text: "x" } } }] };
  globalThis.fetch = async (u, o = {}) => { u = String(u); if (!u.startsWith("https://proj.supabase.co")) return realFetch(u, o);
    if (u.includes("/storage/")) { if (o.method === "HEAD") return new Response(null, { headers: { "content-type": "application/pdf" } }); up.push([u, o.headers["content-type"], o.headers.authorization]); return new Response("{}"); }
    const fn = u.split("/rpc/")[1], a = JSON.parse(o.body); assert.equal(a.tok, "bot-secret"); assert.equal(o.headers.apikey, "pk"); rpc.push([fn, a]);
    if (fail && fn === fail) return new Response(JSON.stringify({ message: "boom" }), { status: 400 });
    const out = { bot_snapshot: site, compounds_list: [{ id: "c1", name: "ברנר", city: "חיפה", streets: { "ברנר": [2, 4], "הגפן": [] } }], bot_upload_ticket: "c".repeat(32), bot_share_link: "https://site.example/#c-tok", bot_put: a.doc_id, market_put: a.deal_id }[fn];
    return new Response(JSON.stringify(out === undefined ? "ok" : out)); };
  assert.equal((await post("/bridge/direct", { url: "http://proj.supabase.co", apikey: "pk", tok: "bot-secret" }, "bridge-secret")).status, 400); assert.equal((await post("/bridge/direct", { url: "https://evil.example", apikey: "pk", tok: "t" }, "bridge-secret")).status, 400);
  sent.length = 0; const on = await (await post("/bridge/direct", { url: "https://proj.supabase.co", apikey: "pk", tok: "bot-secret", site: "https://site.example" }, "bridge-secret")).json(); assert.equal(on.synced, true);
  const h = await (await fetch(base + "/health")).json(); assert.equal(h.direct, true); assert.ok(!JSON.stringify(h).includes("bot-secret"));
  assert.deepEqual(s.snapshot.profiles.map((x) => x.uid), ["u1", "u2"]); assert.equal(s.snapshot.profiles[0].room, "https://site.example/#s-abc"); assert.equal(s.snapshot.compounds[0].streets, "ברנר 2,4; הגפן");
  const sd = s.snapshot.deals[0]; assert.equal(sd.clientLink, "https://site.example/#c-tok"); assert.equal(sd.docFiles[0].name, "נסח טאבו.pdf"); assert.match(sd.videos[0].url, /assets\/b{32}$/); assert.equal(s.snapshot.assetHeaders.apikey, "pk");
  assert.deepEqual(sent, [["972501112233@c.us", "נמצאה התאמה"]]); assert.deepEqual(rpc.find((x) => x[0] === "bot_match_notify")[1], { tok: "bot-secret", match_id: "d1__i1", side: "deal", status: "sent", err: "" });
  await s.syncNow(); assert.equal(sent.length, 1); // the match message is not repeated
  // a document is members only: the bot opens it with its key and reads it again; a file the site refuses stays an error
  { const mock = globalThis.fetch, url = sd.docFiles[0].url, open = new Set(); let tickets = 0, refuse = false; s.state.ctypes = {};
    globalThis.fetch = async (u, o = {}) => { u = String(u); if (u.endsWith("/rpc/bot_read_ticket")) { const a = JSON.parse(o.body); assert.equal(a.tok, "bot-secret"); tickets++; if (refuse) return new Response(JSON.stringify({ message: "no" }), { status: 400 }); open.add(a.asset); return new Response("true"); }
      if (u.includes("/storage/") && o.method !== "POST" && !open.has(u.split("/").pop())) return new Response("{}", { status: 400 });
      if (u.includes("/storage/") && o.method !== "POST" && o.method !== "HEAD") return new Response("PDF", { headers: { "content-type": "application/pdf" } }); return mock(u, o); };
    assert.equal((await s.io.fetchAsset(url)).mime, "application/pdf"); assert.equal(tickets, 1);
    open.clear(); await s.syncNow(); assert.equal(s.snapshot.deals[0].docFiles.length, 1); assert.equal(tickets, 2);
    open.clear(); refuse = true; await assert.rejects(s.io.fetchAsset(url), /asset 400/); await assert.rejects(s.io.fetchAsset("https://other.example/" + "a".repeat(32))); assert.equal(tickets, 3); globalThis.fetch = mock; }
  // the bridge's snapshot now only brings scores
  await post("/bridge/snapshot", { profiles: [], deals: [{ id: "d1", score: 90, scores: { ur: 10, pr: 90, cf: 50 } }] }, "bridge-secret"); assert.equal(s.snapshot.deals[0].score, 90); assert.equal(s.snapshot.profiles.length, 2);
  // a new deal with a photo and a video, then a document on an existing deal
  const b1 = s.brokerByPhone("972501112233"), fsm = await import("node:fs"), pth = await import("node:path");
  for (const [id, mime] of [["m_a1", "image/jpeg"], ["m_a2", "video/mp4"], ["m_a3", "application/pdf"]]) { fsm.writeFileSync(pth.join(process.env.DATA_DIR, "media", id), "x"); s.state.media[id] = { uid: "u1", mime, name: id, size: 1, at: Date.now() }; }
  for (const x of s.state.inbox) x.at -= 2 * 864e5; // earlier test items are older than the duplicate window
  const r1 = s.runTool(b1, "save_deal", { address: "הגפן 4", city: "נשר", price: 1000000, rooms: 3, sqm: 70, rent: 3000, exit_price: 1200000, contact_name: "יוסי", notes: "משופצת", media_ids: ["m_a1", "m_a2"] }, { chatId: "972501112233@c.us", raw: "דירה בגפן 4" });
  assert.match(r1.status, /תוך כשתי דקות/); assert.equal(await s.flush(60e3), 0); // still inside the correction window
  const r2 = s.runTool(b1, "add_to_deal", { deal_id: "d1", media_ids: ["m_a3"], doc_type: "arnona", stage: "nego" }, { chatId: "972501112233@c.us", raw: "" });
  rpc.length = 0; assert.equal(await s.flush(0), 2);
  const put = rpc.find((x) => x[0] === "bot_put")[1]; assert.equal(put.c, "deals"); assert.equal(put.doc_id, r1.id);
  assert.equal(put.d.ownerId, "u1"); assert.equal(put.d.city, "נשר"); assert.equal(put.d.propSqm, 70); assert.equal(put.d.s1p, 1200000); assert.equal(put.d.s1m, 12); assert.equal(put.d.agentName, "דני"); assert.deepEqual(put.d.photos, ["c".repeat(32)]); assert.equal(put.d.videos[0].type, "video/mp4");
  assert.equal(put.d.notes, "משופצת"); assert.match(put.d.qText, /איש קשר: יוסי/); assert.ok(!JSON.stringify(put.d.notes).includes("יוסי")); // the contact stays out of the text clients see
  assert.deepEqual(rpc.find((x) => x[0] === "bot_deal_patch")[1], { tok: "bot-secret", uid: "u1", deal_id: "d1", p: { docs: { arnona: "c".repeat(32) }, flow: "nego" } });
  assert.equal(up.length, 3); assert.equal(up[0][2], "Bearer pk"); assert.ok(s.state.inbox.filter((x) => [r1.id, r2.id].includes(x.id)).every((x) => x.status === "done")); assert.ok(!s.state.media.m_a1);
  // a group listing and an outside broker's listing
  s.state.inbox.push({ id: "wa_hot1", type: "hot_deal", uid: "u2", chatId: "1@g.us", status: "new", at: 1, raw: "מודעה", media: [], data: { address: "ברנר 2", city: "חיפה", price: 5, compoundId: "c1", compoundName: "ברנר", poster_name: "מתווך", poster_phone: "0541", group_name: "קבוצה" } });
  const r3 = s.runTool(b1, "save_market_listing", { address: "הרצל 1", city: "חיפה", source: "yad2", link: "https://yad2.example/1" }, { chatId: "972501112233@c.us", raw: "מודעה" });
  rpc.length = 0; assert.equal(await s.flush(0), 2); const mk = rpc.filter((x) => x[0] === "market_put").map((x) => x[1]);
  assert.equal(mk[0].deal_id, "wa_hot1"); assert.equal(mk[0].d.hot, true); assert.equal(mk[0].d.compoundId, "c1"); assert.equal(mk[0].d.marketSrc, "קבוצת מתווכים"); assert.equal(mk[0].d.coopPhone, "0541"); assert.equal(mk[0].d.review, "ok");
  assert.equal(mk[1].deal_id, r3.id); assert.equal(mk[1].d.marketSrc, "יד 2"); assert.equal(mk[1].d.review, "pending"); assert.equal(mk[1].d.marketLink, "https://yad2.example/1");
  // a failure is retried, and after the fourth try the sender is told
  const r4 = s.runTool(b1, "save_client", { kind: "investor", name: "רות", phone: "0501", equity: 500000 }, { chatId: "972501112233@c.us", raw: "" }); fail = "bot_put"; sent.length = 0;
  for (let i = 0; i < 3; i++) assert.equal(await s.flush(0), 0); assert.equal(s.state.inbox.find((x) => x.id === r4.id).status, "new"); assert.equal(sent.length, 0);
  await s.flush(0); assert.equal(s.state.inbox.find((x) => x.id === r4.id).status, "failed"); assert.match(sent[0][1], /לא הצלחתי/);
  // off again: nothing is sent to the site
  assert.equal((await (await post("/bridge/direct", {}, "bridge-secret")).json()).direct, false); assert.equal(await s.flush(0), 0); assert.equal(await s.syncNow(), false);
  globalThis.fetch = realFetch; await post("/bridge/snapshot", snap, "bridge-secret"); sent.length = 0; calls.length = 0; }
// Claude failure -> broker is told nothing was saved
// the list of groups: management only
{ s.io.groups = async () => [{ chatId: "120363000@g.us", name: "מתווכי חיפה" }, { chatId: "120363555@g.us", name: "קבוצה שקטה" }]; assert.equal(await s.refreshGroups(), true);
  const ceo = s.snapshot.profiles.find((x) => ["מנכ״ל", "סמנכ״ל"].includes(x.rank)), br = s.snapshot.profiles.find((x) => !["מנכ״ל", "סמנכ״ל"].includes(x.rank));
  assert.ok(ceo); const g = s.runTool(ceo, "list_groups", {}, { chatId: "x" }); assert.equal(g.total >= 2, true); assert.ok(g.groups.some((x) => x.name === "קבוצה שקטה")); assert.ok(g.groups.find((x) => x.name === "מתווכי חיפה").last_message.match(/\d/));
  if (br) assert.ok(s.runTool(br, "list_groups", {}, { chatId: "x" }).error); assert.ok(s.runTool({ uid: ceo.uid, guest: true, phone: "1" }, "list_groups", {}, { chatId: "x" }).error);
  s.io.groups = async () => { throw new Error("no"); }; assert.equal(await s.refreshGroups(), false); }
// the bot never confirms a save that did not happen
{ const B = { uid: "u1", name: "דן", rank: "ברוקר", phone: "972500000001" }, n0 = s.state.inbox.length;
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "נשמר הנכס בהדר 3 חיפה." }] }, { stop_reason: "tool_use", content: [{ type: "tool_use", id: "h1", name: "save_deal", input: { address: "הדר 3", city: "חיפה" } }] }, { stop_reason: "end_turn", content: [{ type: "text", text: "נשמר הנכס בהדר 3 חיפה." }] }];
  calls.length = 0; let r = await s.converse(B, "hc1", "תשמור דירה בהדר 3 חיפה", "תשמור דירה בהדר 3 חיפה");
  assert.equal(calls.length, 3); assert.match(JSON.stringify(calls[1].messages), /system check/); assert.equal(s.state.inbox.length, n0 + 1); assert.match(r, /אישור מערכת: הפעולה בוצעה \(הדר 3, חיפה\)/);
  assert.match(s.state.convs.hc1.turns.at(-1).text, /רישום מערכת: בתור הזה בוצעו בפועל save_deal wa_/);
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "שמרתי את שניהם." }] }, { stop_reason: "end_turn", content: [{ type: "text", text: "שמרתי את שניהם." }] }];
  r = await s.converse(B, "hc2", "תשמור", "תשמור"); assert.match(r, /שום דבר לא נשמר/); assert.doesNotMatch(r, /אישור מערכת/); assert.equal(s.state.inbox.length, n0 + 1);
  assert.match(s.state.convs.hc2.turns.at(-1).text, /לא בוצעה שום פעולה במערכת/);
  const d1 = s.runTool(B, "save_deal", { address: "הדר 3", city: "חיפה" }, { chatId: "hc1" }); assert.equal(d1.duplicate, true); assert.equal(s.state.inbox.length, n0 + 1);
  script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "שלום, איך אפשר לעזור?" }] }]; r = await s.converse(B, "hc3", "היי", "היי"); assert.equal(r, "שלום, איך אפשר לעזור?");
  for (const x of s.state.inbox) if (x.status === "new") x.status = "done"; calls.length = 0; sent.length = 0; }
// partner group: an outside member files listings and client profiles there; they wait for management
{ const gsent = []; s.io.sendGroup = async (c, m, q) => { gsent.push([c, m, q]); };
  const pg = (txt, id, name = "משרד משותף") => { const g = hook("120363777", text(txt), id); g.senderData = { chatId: "120363777@g.us", chatName: name, sender: "972529998877@c.us", senderName: "דנה" }; return g; };
  const res = async (g) => (await (await post("/webhook", g, "hook-secret")).json()).result;
  assert.equal((await post("/bridge/partner", { group: "משרד משותף", label: "יסודות" }, "wrong")).status, 401);
  assert.equal((await (await post("/bridge/partner", { group: "משרד משותף", label: "יסודות" }, "bridge-secret")).json()).partners.length, 1);
  const n0 = s.state.inbox.length; calls.length = 0;
  script = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "p1", name: "save_market_listing", input: { address: "הנשיא 5", city: "קריית ים", price: 900000, rooms: 3 } }] }, { stop_reason: "end_turn", content: [{ type: "text", text: "נשמר וממתין לאישור." }] }];
  assert.equal(await res(pg("לעוזר של נקסוס: קריית ים, הנשיא 5, 3 חדרים, 900,000", "pg1")), "group-ask"); await wait(200);
  assert.deepEqual(calls[0].tools.map((x) => x.name).sort(), ["save_client", "save_market_listing", "search_deals", "update_pending_item"]); assert.ok(calls[0].system.some((x) => /partner office \("יסודות"\)/.test(x.text)));
  const it = s.state.inbox.at(-1); assert.equal(s.state.inbox.length, n0 + 1); assert.equal(it.type, "market_deal"); assert.equal(it.guestPhone, "972529998877"); assert.equal(it.data.partner, "יסודות"); assert.equal(it.data.broker_phone, "972529998877"); assert.match(it.data.broker_name, /דנה · יסודות/);
  assert.equal(gsent.length, 1); assert.equal(s.state.partners[0].chatId, "120363777@g.us");
  // same name, another chat: not a partner once the chat id is pinned; a tool outside the list is refused
  const other = pg("לעוזר של נקסוס: מה חדש", "pg2"); other.senderData.chatId = "120363888@g.us"; script = [{ stop_reason: "end_turn", content: [{ type: "text", text: "אין." }] }]; calls.length = 0;
  assert.equal(await res(other), "group-ask"); await wait(150); assert.deepEqual(calls[0].tools.map((x) => x.name), ["search_deals"]);
  assert.ok(s.runTool({ uid: "u1", guest: true, phone: "972529998877", partner: "יסודות", inGroup: true }, "search_investors", {}, { chatId: "x" }).error);
  assert.ok(s.runTool({ uid: "u1", guest: true, phone: "972529998877", inGroup: false }, "save_market_listing", { address: "א 1", city: "חיפה" }, { chatId: "x" }).error);
  assert.equal((await (await post("/bridge/partner", { group: "משרד משותף", off: true }, "bridge-secret")).json()).partners.length, 0);
  for (const x of s.state.inbox) if (x.status === "new") x.status = "done"; delete s.io.sendGroup; calls.length = 0; sent.length = 0; }
// a log group: its messages are kept for the office, the bot stays silent there
{ const b = { uid: "u9", rank: "מנכ״ל", guest: false }, run = (x) => s.runTool(b, "log_groups", x, { chatId: "x" }), G = "120363888@g.us", grp = [], dl = s.io.download, cl = s.io.claude.messages.create, sg = s.io.sendGroup;
  s.state.groupsSeen[G] = { name: "ניהול בית", last: Date.now(), n: 1 }; s.io.sendGroup = async (...x) => { grp.push(x); };
  assert.ok(s.runTool({ uid: "u1", rank: "ברוקר", guest: false }, "log_groups", { action: "add", group: "ניהול בית" }, { chatId: "x" }).error); assert.ok(run({ action: "add", group: "אחרת לגמרי" }).error);
  const msg = (id, extra) => ({ id, chatId: G, group: true, groupName: "ניהול בית", senderName: "מיכל", phone: "972500000009", type: "textMessage", text: "", file: null, ...extra });
  assert.notEqual(s.onIncoming(msg("lg0", { text: "ניקיון 260" })), "group-log"); assert.equal(run({ action: "add", group: "ניהול בית" }).ok, true);
  assert.equal(s.onIncoming(msg("lg1", { text: "נקסוס ניקיון 260 ש״ח" })), "group-log");
  s.io.download = async () => Buffer.from("x"); s.io.claude.messages.create = async () => ({ content: [{ type: "text", text: "סופר, 42.50 ש״ח" }] });
  s.onIncoming(msg("lg2", { type: "imageMessage", text: "קניות", file: { url: "https://x.example/a", mime: "image/jpeg", name: "" } })); await wait(30);
  s.io.download = async () => { throw new Error("gone"); }; s.onIncoming(msg("lg3", { type: "imageMessage", file: { url: "https://x.example/b", mime: "image/jpeg", name: "" } })); await wait(30);
  assert.deepEqual(s.state.glog.map((x) => [x.body, x.extra]), [["נקסוס ניקיון 260 ש״ח", ""], ["קניות", "סופר, 42.50 ש״ח"], ["", "[קובץ שלא נקרא]"]]); assert.equal(grp.length, 0);
  const rf = globalThis.fetch, put = []; let bad = true;
  globalThis.fetch = async (u, o) => { u = String(u); if (u.includes("/rpc/group_log_put")) { if (bad) return new Response("{}", { status: 400 }); put.push(...JSON.parse(o.body).items); return new Response("3"); } return u.includes(".supabase.co") ? new Response("{}", { status: 400 }) : rf(u, o); };
  await post("/bridge/direct", { url: "https://proj.supabase.co", apikey: "pk", tok: "bot-secret" }, "bridge-secret");
  assert.equal(await s.flushLog(), 0); assert.equal(s.state.glog.length, 3); bad = false; assert.equal(await s.flushLog(), 3); assert.equal(s.state.glog.length, 0); assert.equal(put[0].id, "lg1");
  await post("/bridge/direct", {}, "bridge-secret"); globalThis.fetch = rf; assert.equal(run({ action: "remove", group: "ניהול בית" }).ok, true); assert.notEqual(s.onIncoming(msg("lg4", { text: "שלום" })), "group-log");
  s.io.download = dl; s.io.claude.messages.create = cl; if (sg) s.io.sendGroup = sg; delete s.state.groupsSeen[G]; }
// real-estate news: only groups a manager chose, only new articles, one digest a day, daytime only
{ const b = { uid: "u9", rank: "מנכ״ל", guest: false }, run = (a) => s.runTool(b, "news_groups", a, { chatId: "x" });
  s.state.groupsSeen["120363777@g.us"] = { name: "Nexsus צוות", last: Date.now(), n: 1 };
  assert.ok(s.runTool({ uid: "u1", guest: true, phone: "1" }, "news_groups", { action: "add", group: "Nexsus צוות" }, { chatId: "x" }).error);
  assert.ok(run({ action: "add", group: "קבוצה שלא קיימת" }).error); assert.equal(run({ action: "add", group: "Nexsus צוות" }).ok, true);
  const noon = Date.parse("2027-01-04T10:00:00Z"), g = s.state.newsGroups[0]; g.since = noon - 36e5;
  const item = (id, added, date = "2027-01-03") => ({ id, title: "כותרת " + id, summary: "תקציר", url: "https://example.com/" + id, date, added });
  let list = [item("old", noon - 864e5), item("a", noon), item("stale", noon, "2026-01-01")]; const out = [], realSend = s.io.sendNews, rf = globalThis.fetch;
  s.io.sendNews = async (c, m) => { out.push([c, m]); };
  globalThis.fetch = async (u, o) => (String(u).includes("/rpc/news_list") ? new Response(JSON.stringify(list)) : String(u).includes(".supabase.co") ? new Response("{}", { status: 400 }) : rf(u, o));
  await post("/bridge/direct", { url: "https://proj.supabase.co", apikey: "pk", tok: "bot-secret" }, "bridge-secret"); assert.ok(s.directOn());
  await s.newsTick(Date.parse("2027-01-02T10:00:00Z")); await s.newsTick(Date.parse("2027-01-04T22:00:00Z")); await s.newsTick(noon); assert.equal(out.length, 0); // Saturday, night, first sight
  await s.newsTick(noon + 6e5); assert.equal(out.length, 1); assert.equal(out[0][0], "120363777@g.us"); assert.match(out[0][1], /כותרת a/); assert.doesNotMatch(out[0][1], /old|stale/);
  list.push(item("b", noon + 1)); await s.newsTick(noon + 12e5); await s.newsTick(noon + 18e5); assert.equal(out.length, 1); // one a day
  await s.newsTick(noon + 864e5); await s.newsTick(noon + 864e5 + 6e5); assert.equal(out.length, 2); assert.doesNotMatch(out[1][1], /כותרת a/);
  await assert.rejects(realSend("999@g.us", "x")); assert.equal(run({ action: "remove", group: "Nexsus צוות" }).ok, true); await assert.rejects(realSend("120363777@g.us", "x"));
  await post("/bridge/direct", {}, "bridge-secret"); globalThis.fetch = rf; s.io.sendNews = realSend; delete s.state.groupsSeen["120363777@g.us"]; }
s.io.claude.messages.create = async () => { throw new Error("down"); }; sent.length = 0;
await post("/webhook", hook("972501112233", text("דירה בחיפה"), "f1"), "hook-secret"); await wait(150);
assert.match(sent[0][1], /תקלה/);
// accuracy: one spelling for places, no second copy of a deal that is already in the room, owner and message for a teammate
{
  const keep = JSON.parse(JSON.stringify(s.snapshot)), ctx = { chatId: "972509998877@c.us", raw: "x" };
  assert.equal((await post("/bridge/direct", {}, "bridge-secret")).status, 200);
  const sn = { profiles: [{ uid: "a1", name: "נדב טהור", rank: "מנכ״ל", phone: "0509998877" }, { uid: "a2", name: "אוהד אילני", rank: "סמנכ״ל", phone: "0522223344" }, { uid: "a3", name: "דני כהן", rank: "ברוקר", phone: "0501112233" }, { uid: "a4", name: "דני לוי", rank: "ברוקר", phone: "0501112234" }],
    deals: [{ id: "z1", ownerId: "a1", address: "שפרינצק 3", city: "קריית ים", price: 1349000, flow: "first" }, { id: "z2", ownerId: "a1", address: "פלמ״ח 16", city: "קרית אתא", price: 750000, flow: "first" }, { id: "z3", ownerId: "a2", address: "הרצל 5", city: "חיפה", watch: true, flow: "first" }], investors: [] };
  assert.equal((await post("/bridge/snapshot", sn, "bridge-secret")).status, 200);
  const boss = s.brokerByPhone("0509998877"), dani = s.brokerByPhone("0501112233"), n0 = s.state.inbox.length;
  assert.equal(s.runTool(boss, "search_deals", { city: "קרית ים" }, ctx).total, 1);
  assert.equal(s.runTool(boss, "search_deals", { city: "קריית אתא", text: "פלמח" }, ctx).total, 1);
  let o = s.runTool(boss, "save_market_listing", { address: "רחוב שפרינצק 3", city: "קרית ים", price: 1 }, ctx);
  assert.ok(o.error); assert.equal(o.existing[0].id, "z1"); assert.equal(s.state.inbox.length, n0);
  assert.equal(s.runTool(dani, "save_deal", { address: "הרצל 5", city: "חיפה" }, ctx).ok, true); // a deal the sender may not see is not revealed
  o = s.runTool(boss, "save_deal", { address: "שפרינצק 3", city: "קרית ים", different_unit: true, assign_to: "אוהד" }, ctx);
  assert.equal(o.owner, "אוהד אילני"); let it = s.state.inbox.at(-1); assert.equal(it.uid, "a2"); assert.equal(it.data.city, "קריית ים"); assert.equal(it.data.assign_to, undefined);
  assert.equal(s.runTool(boss, "update_pending_item", { id: it.id, fields: { price: 5 } }, ctx).ok, true); // the one who saved it may still correct it
  assert.ok(s.runTool(dani, "save_deal", { address: "גפן 9", city: "נשר", assign_to: "אוהד" }, ctx).error);
  assert.match(s.runTool(boss, "message_teammate", { to_name: "דני", text: "x" }, ctx).error, /כמה/);
  sent.length = 0; assert.equal(s.runTool(boss, "message_teammate", { to_name: "אוהד", text: "לבדוק את התוכניות" }, ctx).ok, true); await wait(10);
  assert.equal(sent[0][0], "972522223344@c.us"); assert.match(sent[0][1], /נדב טהור/);
  assert.ok(s.runTool(s.guestFor("0533333333"), "message_teammate", { to_name: "אוהד", text: "x" }, ctx).error);
  assert.equal((await post("/bridge/snapshot", keep, "bridge-secret")).status, 200);
}

console.log("all checks passed"); srv.close(); process.exit(0);
