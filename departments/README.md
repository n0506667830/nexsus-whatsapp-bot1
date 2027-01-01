# Department bots: renovations, academy, Coco Villa

One server, one WhatsApp number (Green API instance) per department. Separate from the deal-room bot in the parent folder.

- **Draft mode is the default.** Every answer goes to the owner's WhatsApp first; "שלח 12" sends it, "שלח 12 <text>" sends a corrected one. "מצב חי" lets that department answer by itself, "מצב כבוי" silences it.
- **Teaching:** the owner writes "למד ..." to the department's number. Base knowledge is in `knowledge/`. This repository is public: nothing private goes there (no exact villa address, codes or phones).
- **A person always wins:** when someone answers a client from the phone itself, the bot is quiet in that chat for 12 hours.
- **Answers only.** It never starts a conversation with a client and never writes in a group.
- **Cleaners' group:** the Coco number may sit in the group named in `COCO_CLEANER_GROUP`. Messages are only read, and wait in `/bridge/inbox` for the finance worker.

## Run

    npm install && npm test      # local checks, no network
    npm start

Railway: a second service from this repository with root directory `departments`, a volume at `/data`, the variables in `.env.example`, and a public domain in `PUBLIC_URL`. The server points each Green API instance at `/webhook/<reno|academy|coco>` by itself. A department with no instance is off.

## Bridge (`Authorization: Bearer BRIDGE_TOKEN`)

| Call | Purpose |
| --- | --- |
| `GET /bridge/inbox` | New leads, cleaners' messages, questions the bots could not answer |
| `POST /bridge/ack` | `{ids:[…]}` marks leads and cleaners' messages as handled |
| `POST /bridge/teach` | `{dept, text}` adds a fact, like "למד" |
