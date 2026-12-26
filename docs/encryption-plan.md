# End-to-end encryption: plan

**Not built. Messages are not end-to-end encrypted today.** Replies, reactions and unsending are live, in a simpler
form than described here: the message text is still stored as text. Everything below about encryption and photos
waits for a review by an outside cryptographer.

## Verdict
Build this now, but **do not enable or advertise E2EE until an external cryptographer has reviewed it**. The primitives are standard, but the composition is ours. Safest staged alternative:
- **Stage 1:** ship reply, reactions and unsend over today's server-readable transport, using the final payload format. Keep the README's current wording.
- **Stage 2:** swap the codec to `env` after review.
- **Photos wait for Stage 2** and for an illegal-image handling process.

I checked the byte layout and key schedule with Node's crypto in memory (golden vector below). I measured nothing on a phone.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| libsignal | No | `@signalapp/libsignal-client` 0.110 is AGPL-3.0 and a Node package. The RN port `react-native-libsignal-client` 0.1.44 is also AGPL, last touched Dec 2025. `@privacyresearch/…` is GPL-3. AGPL/GPL would put source obligations on the app. |
| vodozemac/olm | No | No standalone RN package under the names I tried. `@unomed/react-native-matrix-sdk` is the whole Matrix SDK (253 MB unpacked). `@matrix-org/olm` was superseded by vodozemac. |
| Double Ratchet generally | Not now | Ratchet keys are single-use, but this app stores no messages and refetches them. It would need an encrypted local database plus crash-safe ratchet state. |
| tweetnacl | No | Last release was years ago; no HKDF or AAD. |
| react-native-libsodium 1.7 (MIT) | Fallback | Native and faster, but a partial API; HKDF is marked `_unstable`. |
| react-native-quick-crypto 1.1 (MIT) | Fallback if noble is too slow | Active, OpenSSL-backed; adds Nitro modules. |
| **@noble/curves, ciphers, hashes 2.5 (MIT)** | **Yes, pin exact versions** | Pure JS, maintained. Audits cover older versions (ciphers 1.0, Cure53 2024; hashes 1.0, 2022). JS gives no constant-time guarantee. |
| Random | `expo-crypto` **`getRandomValues`** (Android `SecureRandom`) | Avoid `getRandomBytes`: in dev builds with remote debugging it uses `Math.random`. Never call noble's `randomBytes` or polyfill it. Replace `newId()` in `messages.ts`, which uses `Math.random`. |

**Construction:** `crypto_box`-style X25519 between *rotating, signed* epoch keys, plus HKDF and ChaCha20-Poly1305. Each side needs one DH per epoch pair, then only symmetric work (cache K and signature checks in memory). Both people derive the same key, so the sender can reread their own messages with no second copy.

**Performance gate:** on a low-end phone in a release build, a cold open of 50 messages must be ≤500 ms. If not, swap primitives for quick-crypto behind the same interface.

| Property | Given? |
|---|---|
| Server cannot read content | Yes, unless it substitutes keys at first contact or ships a bad app |
| Forward secrecy | Coarse: about 11 days if the app is opened daily, longer if not. Not per message. |
| Post-compromise recovery | Passive theft of an epoch key heals after rotation. Theft of the identity key does not. |
| Deniability | Yes cryptographically: only epoch keys are signed. The server still knows who sent what. |
| Impersonation after key theft (KCI) | Not prevented: whoever steals your epoch key can forge others *to you* |
| Metadata (who, when, size bucket, kind, seen, online) | Not hidden |
| Post-quantum | No |

## Keys
- **Identity `ik`:** Ed25519, one per account and phone.
- **Epoch key:** X25519 with a u32 counter starting at 1. Rotate when the app opens and the current key is over 24 h old.
- **Deletion:** delete an epoch private key 10 days after its successor is accepted by the server (24 h stale-send window + 7 d + 24 h + 1 d margin). Never delete the current one.
- **Storage:** expo-secure-store, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, namespaced by Firebase uid:
  - `e2e.<uid>.id`: 32-byte seed
  - `e2e.<uid>.ep`: up to about 12 epochs, under 1 KB
  - `pin.<uid>.<username>`: `{ik, epoch, verified}`, one item per contact

  Keep every value below 2 KB. `allowBackup` is already false. Write, read back, then publish.
- **Sign-out:** keep keys. **Account deletion:** wipe local keys; the server deletes `keys` and blobs.
- **Reinstall or second phone:** if the server has a different `ik`, show "Use Ashlet on this phone? Messages sent to your other phone can't be opened here." Only a tap sends `replace:true`. The server then drops the old phone's push tokens and sockets. The old phone gets `409 KEYS_REPLACED` and must never replace automatically.
- **Read errors:** a Keystore *error* is not "missing". Retry; never regenerate silently.

**Pinning:** pin the contact's `ik` on first request sent or received. If it changes, or an epoch goes backwards:
- Clear `verified` and show "@x's security code changed. They may have a new phone, or someone may be intercepting."
- Disable sending until the user taps Continue.

**Verify screen:** SHA-512("ashlet/1 safety" ‖ for each party, sorted by ik: ik ‖ len8 ‖ username). Take the first 60 bytes as 12 groups, each 5 bytes big-endian mod 100000, zero-padded. Compare in person or by call. Skip QR in v1: it needs the camera permission the app deliberately lacks.

**Unreadable messages:** show "Can't be opened on this phone", never the reason or raw data. Do not mark them seen. `POST /chats/:id/unreadable {ids}` (recipient only) sets `failedAt` and expiry to +24 h. The sender sees "They couldn't open this. Send again."

## Envelope (integers big-endian)

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | version `01` |
| 1 | 1 | suite `01` |
| 2 | 32 | sender ik |
| 34 | 4 | sender epoch |
| 38 | 32 | sender epoch pub |
| 70 | 64 | sender epoch signature |
| 134 | 32 | recipient ik |
| 166 | 4 | recipient epoch |
| 170 | 32 | recipient epoch pub |
| 202 | 64 | recipient epoch signature |
| 266 | 32 | random salt |
| 298 | 32 | key commitment |
| 330 | n | ciphertext ‖ 16-byte tag |

`H` = bytes 0–297. Both epoch signatures are included so a sender rereading their own message can verify the peer key; otherwise the server could forge "mine" messages.

```
epochSig = Ed25519(ik, "ashlet/1 epoch" ‖ ik ‖ u32 epoch ‖ pub)
dh  = X25519(myEpochPriv, peerEpochPub)        // reject all-zero
K   = HKDF-SHA256(ikm=dh, salt="ashlet/1", info="ashlet/1 pair"
        ‖ sIk‖sEpoch‖sPub ‖ rIk‖rEpoch‖rPub, 32)
mk  = HKDF-SHA256(ikm=K, salt=salt, info="ashlet/1 msg", 32)
ek(32)‖nonce(12)‖commit(32) = HKDF-Expand-SHA256(mk, "ashlet/1 open", 76)
AD  = "ashlet/1 ad" ‖ H ‖ kind u8 ‖ clientId(16) ‖ targetClientId(16, zero if none)
ct  = ChaCha20-Poly1305(ek, nonce, AD, pad(payload))
```

- **Kinds:** 1 message, 2 reaction, 3 request.
- **Padding:** `80` then zeros, to 256/512/1024/2048/4096/8192. Max envelope is 8,538 bytes (11,384 base64), inside the 16 KB JSON limit.
- **Conversation binding:** the two identity keys. A request has no conversation ID yet, and `pairKey` guarantees one chat per pair.

**Open:**
1. Check length, version, suite.
2. The server's `mine` says which side must be me. That ik must be mine, and its epoch pub must match my stored key.
3. The other ik must equal the pin.
4. Verify both signatures.
5. Derive, compare commitment, decrypt, unpad strictly, schema-check.
6. Reject if inner `t` differs from server `sentAt` by more than 24 h, or if clientId is a duplicate.

**Payload (UTF-8 JSON, unknown types show "Update Ashlet to see this"):**
```
{v:1,t:ms,type:"text",text,re?:clientId}
{v:1,t:ms,type:"photo",blob:{id,key,sha256,w,h},re?}
{v:1,t:ms,type:"reaction",emoji}
```
A reply carries **only the reference**. Quoted text would outlive the burned original; show "That message has burned" instead.

**Golden vector:** identity seeds 32×`01` (sender) and 32×`02`; X25519 private keys 32×`03` and 32×`04`; both epochs 1; salt 32×`05`; clientId 16×`06`; kind 1; payload `{"v":1,"t":1800000000000,"type":"text","text":"Hello"}`.
- dh `40e47a3f525bdcac491d418978d7db5af623ac7afe7623c6d78a5d4fce9d0f63`
- K `3d41af97aabfdfd935febce10cecbb2fde2498320064ef5508921f752f756615`
- mk `2cd3870d8138d3017f11f9f5339d8fcf6e053d11538bda12dc64754c209a9c65`
- envelope 602 bytes, SHA-256 `aec892c324d10e162640e2748954a2c4338d3ae94eb272a391a11967eda330fc`

## Mongo
```
keys:     {_id:userId, ik:Bin32, epochs:[{n,pub,sig,createdAt,supersededAt?}], updatedAt}
messages: existing minus text, plus {kind:1|3, env:Bin, rev:int, blobId?, failedAt?,
           reactions?:{s?:{clientId,env}, r?:{clientId,env}}}   // s = message's sender
blobs:    {_id:random24 base64url, chatId, ownerId, messageId|null, size, data:Bin, expiresAt}
```
- Blob indexes: TTL on `expiresAt`, plus `ownerId` and `chatId`.
- Stage 1 stores `body` (the payload object) where `env` will go.
- Every mutation increments `rev`. In `merge()`, the highest `rev` wins, replacing the seen/delivered rules.

## API

| Route | Notes |
|---|---|
| `PUT /me/keys {ik, epoch:{n,pub,sig}, replace?}` | Verify signature; `n` = last+1 for the same ik. 409 `KEYS_EXIST` if ik differs without `replace`. |
| `GET /users/:username`, `GET /chats`, `GET /requests` | Add `keys:{ik,n,pub,sig}` or null |
| `POST /requests {username, clientId, env}` | Client now chooses clientId. Text only, still ≤300 characters (client-enforced). No keys → 409 `PEER_NOT_READY`. |
| `POST /chats/:id/messages {clientId, env, blobId?}` | 409 `STALE_KEY {keys}` if the recipient key is neither current nor superseded <24 h ago. Client re-checks the pin, re-seals, retries once with the same clientId. |
| `PUT` / `DELETE /chats/:id/messages/:mid/reaction {clientId, env}` | One per person, latest wins, dies with the message. No push. |
| `DELETE /chats/:id/messages/:mid` | Sender only. Hard-deletes message, reactions and blob. No tombstone. |
| `POST /chats/:id/blobs` (octet-stream) → `{blobId}`; `GET /chats/:id/blobs/:id` | GET is recipient-only |

- **Sockets:** `message` and `updated` carry `{id,clientId,kind,mine,env,rev,blobId,reactions:{mine?,theirs?},…ticks}`. New `removed {chatId, ids}`.
- **Server validation:** strict base64; envelope length ∈ {346 + bucket}; bytes 0–1 = `0101`; sender ik and epoch match the caller; recipient ik matches the peer; clientId is 32 lowercase hex. The server cannot validate content.
- **Push:** unchanged and already content-free. Never decrypt in notifications.

## Reports
The reporter sends `{messageId, mk}` instead of plaintext. The server recomputes the commitment and opens **its own stored envelope** with `node:crypto`, then stores the text.
- This reveals only the chosen messages, because `mk` is one-way from `K`.
- A reporter cannot invent text: the server knows the sender's signed-in account uploaded that envelope. Separate message franking is unnecessary.
- It proves nothing to outsiders who do not trust the server.
- If opening fails, file the report without the copy.
- Unsent messages cannot be reported. Accept this for v1.

## Photos
1. Pick; resize longest edge to 1280; JPEG 0.7 (re-encoding strips EXIF, as `edit-profile.tsx` already does). Reduce until ≤400 KB.
2. Encrypt with a random 32-byte key: ChaCha20-Poly1305, zero nonce (key used once), AD `"ashlet/1 blob"`. Pad to 64 KB steps, 448 KB max. The key travels in the message payload.
3. Delete picker and manipulator cache files with `expo-file-system`; both leave copies on disk.
4. Recipient sees a covered tile. Tap → download → verify SHA-256 → decrypt → `POST /seen` → show. Scrolling must **not** mark photos seen.
5. On seen, blob expiry becomes now + 2 min (crash grace). The message row keeps its normal 24 h and reads "Photo opened". Unopened photos go at 7 days. The sender cannot reopen a photo.
6. Render from a memory data URI. Confirm on a device that nothing reaches the image disk cache.

**Limits:** no photos in requests. Unattached blobs expire in 1 h. 10 live and 30 per day per user. Global `BLOB_BUDGET_BYTES` = 300 MB (about 700 photos), then 507 `PHOTOS_FULL`. At most 6 blob transfers at once (503 otherwise), about 3 MB of buffers, so neither streaming nor GridFS is needed. Move to object storage before growth; the format does not change.

Reported photos: the server can decrypt one only while its blob exists. Decide retention and legal reporting first.

## Rollout (no downgrade)
1. **Server:** accept old `text` and new `body`; ship `/config`. Return 426 `UPDATE_REQUIRED` below the minimum `X-App-Version` (a missing header counts as old, since versionCode 6 does not know `/config`).
2. **App A:** update gate, payload format, reply/reactions/unsend.
3. External review; fix findings.
4. **App B:** publishes keys, sends only `env`. The plaintext send and render code is **deleted**, not flagged off. Peer without keys → "They need to update Ashlet." Incoming plaintext → "Sent from an older version", never its text, since the server could inject it.
5. Same day: raise `minVersionCode` to B and set `E2EE_REQUIRED` so the server rejects `text`/`body`.
6. After 8 days, confirm no plaintext messages remain; remove legacy fields. Atlas backups, if any, keep old text longer.

A hostile `/config` can only lock people out. No server value may ever make B send plaintext.

## Files
**Server**
- new `keys.ts`, `envelope.ts` (parse and report opening), `blobs.ts`
- `app.ts`: routes, schemas
- `conversations.ts`: `request`, `send`, `page`, `markSeen` (blob expiry), `remove`/`removeAll` (blobs), react, unsend, unreadable
- `realtime.ts`: `toMessage`, `removed`
- `safety.ts`: report input
- `push.ts`: drop tokens on key replacement
- `service.ts`: wire new stores

**Mobile**
- new pure `lib/crypto/{envelope,keys,safety}.ts` (randomness injected, testable with `node --test`)
- new `lib/{keystore,content,photo}.ts`, `app/(main)/verify/[id].tsx`, `photo/[id].tsx`
- `api.ts`, `messages.ts` (seal once per clientId; open on load), `live.ts`, `inbox.tsx` (open requests), `session.tsx` (key setup before `ready`), `sign-in.ts`
- screens: `chat/[id].tsx`, `requests.tsx`, `find.tsx`, `report.tsx`, `person/[id].tsx`, `delete-account.tsx`

## Tests
- **Crypto:** RFC 7748, 8032, 5869 and 8439 vectors; the golden vector in both app and server; flipping any byte fails; swapped kind, clientId, target or direction fails; small-order keys; every padding boundary; emoji and 2,000-character text.
- **Server:** wrong ik, epoch or length; STALE_KEY; replacement and old-phone lockout; resend idempotency; only the sender unsends; one reaction per side; report with right and wrong `mk`; blob access, quotas, expiry, account deletion; plaintext rejected when required.
- **Device:** reinstall, second phone, offline 15 days then open, wrong clock, app killed mid-rotation, 50-message timing.

## Abuse cases

| Attack | Result |
|---|---|
| Server swaps keys at first contact | **Undetected unless codes are compared** |
| Server swaps keys later | Notice; sending stops |
| Server replays, drops, delays | Replay limited to about 24 h by the `t` check; drops undetectable |
| Stolen Google sign-in | Contacts see a changed code; old messages stay unreadable |
| Harasser unsends quickly | Evidence lost; blocking and an evidence-free report remain |
| Spam requests | No content filtering possible; rely on rate limits and report counts |
| Modified client keeps photos | Unpreventable |

## Wording
- **May, after review:** "End-to-end encrypted. Ashlet's server can't read your messages." "Compare security codes to be sure nobody is intercepting." "If you report a message, we can read that message."
- **May not:** "Signal-grade", "military-grade", "unhackable", "anonymous", "nobody can ever recover", "photos can't be saved", or "we know nothing about you". Do not call Stage 1 encrypted beyond "on its way to and from the server".

## Residual risks for the external reviewer
1. The composition: K derivation, commitment, deniable authentication with KCI exposure.
2. No key transparency; trust on first use.
3. JS timing leaks; secrets cannot be reliably wiped from Hermes memory.
4. Whether about 11 days of forward secrecy suits this product, or a ratchet is needed later.
5. Keystore/secure-store deletion and recovery across Android vendors.
6. Report flow and `mk` disclosure.
7. App supply chain: OTA updates, signing keys, noble versions newer than the audits.

### Critical Files for Implementation
- server/src/conversations.ts
- server/src/app.ts
- server/src/realtime.ts
- mobile/src/lib/messages.ts
- mobile/src/lib/api.ts