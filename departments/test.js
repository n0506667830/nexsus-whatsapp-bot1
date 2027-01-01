// Local checks with WhatsApp and Claude replaced by fakes: node test.js
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dept-"));
Object.assign(process.env, { DATA_DIR: dir, DEBOUNCE_MS: "20", WEBHOOK_TOKEN: "hook", BRIDGE_TOKEN: "bridge", OWNER_PHONES: "0501111111", COCO_ALERTS: "0502222222", COCO_CLEANER_GROUP: "ניקיון קוקו" });
for (const [k, id] of [["RENO", 1], ["ACADEMY", 2], ["COCO", 3]]) Object.assign(process.env, { [k + "_GREEN_URL"]: "https://x.invalid", [k + "_GREEN_ID"]: String(id), [k + "_GREEN_TOKEN"]: "t" });
const s = await import("./server.js"); const sent = [], calls = []; let script = [];
s.io.send = async (l, c, m) => { if (!c.endsWith("@c.us")) throw new Error("group"); sent.push([l.key, c, m]); }; s.io.download = async () => Buffer.from("x");
s.io.claude = { beta: { messages: { create: async (r) => { calls.push(JSON.parse(JSON.stringify(r))); const x = script.shift(); if (x instanceof Error) throw x; return x; } } } };
const srv = http.createServer(s.handle).listen(0), base = "http://127.0.0.1:" + srv.address().port, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (p, b, t) => fetch(base + p, { method: "POST", headers: { authorization: "Bearer " + t }, body: JSON.stringify(b) });
let n = 0; const ID = { reno: 1, academy: 2, coco: 3 };
const msg = (dept, phone, text, o = {}) => post("/webhook/" + dept, { typeWebhook: o.out ? "outgoingMessageReceived" : "incomingMessageReceived", instanceData: { idInstance: ID[dept] }, idMessage: o.id || "m" + ++n, senderData: { chatId: o.group ? "1@g.us" : "972" + phone.slice(1) + "@c.us", chatName: o.group, sender: "972" + phone.slice(1) + "@c.us", senderName: "יעל" }, messageData: o.file || { typeMessage: "textMessage", textMessageData: { textMessage: text } } }, "hook").then((r) => r.json());
const say = (t) => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] }), use = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t" + ++n, name, input }] });
const C = "0503333333", CC = "972503333333@c.us", O = "0501111111", OO = "972501111111@c.us";

assert.equal((await post("/webhook/reno", {}, "bad")).status, 401); assert.equal((await post("/webhook/constructor", {}, "hook").then((r) => r.json())).ignored, true);
// draft is the default: the client gets nothing until the owner approves, and a repeated approval sends nothing more
script = [say("שלום, כאן העוזר הדיגיטלי")]; await msg("reno", C, "היי"); await msg("reno", C, "רוצה לשפץ"); await wait(60);
assert.equal(calls.length, 1); assert.match(JSON.stringify(calls[0].messages), /היי\\nרוצה לשפץ/); assert.ok(!sent.some((x) => x[1] === CC)); assert.match(sent[0][2], /טיוטה 1/);
await msg("academy", O, "שלח 1"); await wait(10); assert.ok(!sent.some((x) => x[1] === CC)); // another department cannot send it
await msg("reno", O, "שלח 1"); await msg("reno", O, "שלח 1"); await wait(20); assert.deepEqual(sent.filter((x) => x[1] === CC).map((x) => x[2]), ["שלום, כאן העוזר הדיגיטלי"]);
// an edited draft
script = [say("x")]; await msg("reno", C, "מה המחיר?"); await wait(60); await msg("reno", O, "שלח 2 נחזור אליך היום"); await wait(20); assert.equal(sent.filter((x) => x[1] === CC).at(-1)[2], "נחזור אליך היום");
// live mode: lead saved once, completed later, owner and alerts told
await msg("coco", O, "מצב חי"); sent.length = 0; script = [use("save_lead", { name: "יעל", need: "לילה לזוג" }), say("רשמתי, הצוות יחזור")]; await msg("coco", C, "רוצים לילה"); await wait(60);
assert.equal(sent.at(-1)[1], CC); assert.ok(sent.some((x) => x[1] === "972502222222@c.us")); script = [use("save_lead", { name: "יעל", need: "לילה לזוג", details: "7.1" }), say("עודכן")]; await msg("coco", C, "ב-7.1"); await wait(60); assert.equal(s.state.leads.length, 1); assert.equal(s.state.leads[0].details, "7.1");
// a claim without a tool is checked
script = [say("העברתי לצוות"), use("handoff", { reason: "תקלה", urgent: true }), say("הצוות קיבל התראה")]; sent.length = 0; await msg("coco", C, "הג׳קוזי לא עובד"); await wait(60); assert.equal(sent.at(-1)[2], "הצוות קיבל התראה"); assert.ok(sent.some((x) => /דחוף/.test(x[2])));
// a person answered from the phone: the bot is quiet in that chat only
assert.equal((await msg("coco", C, "אני מטפל", { out: true })).result, "paused"); const k = calls.length; assert.equal((await msg("coco", C, "תודה")).result, "human"); await wait(40); assert.equal(calls.length, k);
// cleaners' group: read, never answered; other groups ignored
sent.length = 0; assert.equal((await msg("coco", "0504444444", "5 שעות היום", { group: "ניקיון קוקו" })).result, "cleaner"); assert.equal((await msg("coco", "0504444444", "x", { group: "אחרת" })).result, "group-ignored"); assert.equal((await msg("reno", "0504444444", "x", { group: "ניקיון קוקו" })).result, "group-ignored"); await wait(40); assert.equal(sent.length, 0);
// teaching reaches this department's prompt only; a client cannot teach
await msg("coco", O, "למד יש מנגל גז"); await wait(10); assert.match(s.systemFor(s.LINES.coco), /מנגל גז/); assert.doesNotMatch(s.systemFor(s.LINES.reno), /מנגל גז/);
script = [say("בסדר")]; assert.equal((await msg("academy", C, "למד הקורס חינם")).result, "queued"); await wait(50); assert.doesNotMatch(s.systemFor(s.LINES.academy), /חינם/);
// failure and refusal: the client gets nothing, the owner is told; duplicates and off
for (const bad of [new Error("down"), { stop_reason: "refusal", content: [] }]) { sent.length = 0; script = [bad]; await msg("academy", "0505555555", "שלום"); await wait(60); assert.ok(sent.length && sent.every((x) => x[1] === OO) && /לא הצליח/.test(sent[0][2])); }
assert.equal((await msg("academy", C, "a", { id: "same" })).result, "queued"); script = [say("a")]; assert.equal((await msg("academy", C, "a", { id: "same" })).result, "dup"); await wait(50);
await msg("academy", O, "מצב כבוי"); await wait(5); assert.equal((await msg("academy", C, "b")).result, "off");
// pictures reach the model; voice without a transcriber asks to write
script = [say("a")]; await msg("reno", "0506666666", "", { file: { typeMessage: "imageMessage", fileMessageData: { downloadUrl: "https://x/y", mimeType: "image/jpeg", caption: "הסלון" } } }); await wait(60); assert.equal(calls.at(-1).messages.at(-1).content[0].type, "image");
// bridge
assert.equal((await fetch(base + "/bridge/inbox")).status, 401); const ib = await (await fetch(base + "/bridge/inbox", { headers: { authorization: "Bearer bridge" } })).json(); assert.equal(ib.cleaner.length, 1); assert.equal((await (await post("/bridge/ack", { ids: [ib.cleaner[0].id] }, "bridge")).json()).acked, 1);
s.cleanup(Date.now() + 40 * 864e5); assert.equal(Object.keys(s.state.chats).length, 0);
console.log("all checks passed"); srv.close(); process.exit(0);
