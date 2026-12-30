# Account worker messages

Start `worker.mjs` with `workerData: { account, home }`. The worker owns its account's connection, controller, and files. Messages use structured clone.

## Worker to main

- `{ type: 'status', status }` is a changed snapshot, published at most four times per second. `status` contains `connection: { state, message }`, `role: { id, name, level, sect, mapId, mapName, moneyCopper, yuanbao } | null`, `enabled`, `busy`, `reason`, `pausedBySelf`, `manualUntil`, `battle: { stage, party, hpPct, mpPct }`, `rates`, and `version` (the script version). `manualUntil` is an epoch millisecond timestamp. `party` is the member count. HP and MP are whole percentages or `null` when unavailable. The connection states are `connecting`, `login`, `entering`, `online`, `recovering`, `revoked`, `failed`, and `stopped`.
- `status.tower` carries `{ active, phase, canStart, canStop, canResume, reason, text, floor, cleared }`. `reason` explains an unavailable action. `floor` and `cleared` describe the current round. `text` is the line displayed in the battle header.
- While waiting for a connection retry, `status.connection.retryAt` gives its scheduled time in epoch milliseconds. `status.connection.retryKind` is `rateLimit` during login backoff or `extended` during the minute-long outage cadence.
- `status.persistenceError` is a string while a storage, log, or revocation write needs attention, otherwise `null`. A storage or log failure suspends automation and blocks game actions. After writes recover, the worker resumes automation if the failure paused it and no later start or pause command superseded it.
- `status.reloginAt` is the scheduled login time in epoch milliseconds, or `null`. `status.notice` is the current role's pending player notice, or `null`. Use `ackNotice` to acknowledge it explicitly.
- `rates` is `null` below one minute of sampled wall time. It uses the core's `summary().recent` bucket. The numeric fields are `exp`, `gold` (drops plus sales), `net` (gold less potion costs), `kills`, and `potion` (cost), all per hour. Money is in copper.
- `{ type: 'log', entry }` carries each new core log entry, including connection transitions. Entry fields are `at` (epoch milliseconds), `time`, `role`, `level`, and `text`. Use this stream for a complete chronological display of connection transitions.
- `{ type: 'logs', entries }` seeds the client's recent log after the role's log storage loads. It contains up to 100 entries in chronological order, with the same fields as `log`. Merge the batch with live entries that arrived during startup.
- `{ type: 'logs', entries }` seeds the latest role log history after log storage becomes ready. `entries` are sanitized and ordered oldest to newest, with at most 100 rows. Live `{ type: 'log' }` messages continue after the seed.
- `{ type: 'reply', id, ok: true, value }` or `{ type: 'reply', id, ok: false, error }` answers a command. `error` is a string.
- `{ type: 'view', screen, model }` is a screen-specific model from the active subscription. It is sent once on subscription and again when it changes, at least 250 ms between updates to the same subscription.
- `{ type: 'fatal', error }` precedes a worker crash when it can report one. The supervisor should also handle worker errors and unexpected exits.
- `{ type: 'terminal', error }` precedes exit code `77`. Ownership contention and removal from the registry are terminal worker results.
- `{ type: 'revoked', value }` carries the current revocation or `null` when relogin clears it. The worker also saves revocation to its account directory. A supervisor should pass the last `value` as `workerData.restoredRevocation` on replacement so revocation still holds if a disk write failed.

## Main to worker

Send `{ type: 'command', id, name, args }` with a unique `id` for each pending command. `args` is an optional object. Commands execute in receive order.

| Command | Arguments | Result |
| --- | --- | --- |
| `start` | | Whether the controller is enabled |
| `pause` | Optional `reason` string | Whether the controller is enabled |
| `relogin` | | Begins fresh login from `revoked` or `failed` using saved credentials. Check `status` for its outcome. |
| `ackNotice` | | Whether the worker sent an acknowledgement request for the pending player notice |
| `stopBattle` | | Whether the game accepted the stop attempt or was already idle |
| `clearAutoLocks` | | Queues unlocks for remembered script-owned equipment locks, even while paused. Returns `{ queued, roleId }`; `queued` is the number of unique owned IDs newly queued, and `roleId` is the current role ID or `0` when unavailable. |
| `preview` | | Core plan preview |
| `status` | | Current status snapshot |
| `statistics` | | Core statistics summary, or `null` before role load |
| `inventory` | | `inventoryCapacity`, `bagItems`, `equipments`, `warehouseItems`, `warehouseEquips` |
| `getConfig`, `exportConfig` | | Current plain configuration object |
| `setConfig` | `config` | Normalized saved configuration |
| `setConfigPath` | `path`, `value`. For `trade.sell` or `trade.buy`, pass `operation: { type: 'add', value }`, `{ type: 'update', index, ruleId, value }`, or `{ type: 'delete', index, ruleId }`. | `{ ok: true, message, value }` contains the normalized field value. Trade updates and deletes require the current rule ID at the supplied index, so stale edits fail without changing configuration. |
| `resetConfig` | | Resets settings to core defaults while preserving the current shared or per-role scope and unrelated stored data. Returns `{ ok: true, message, value }` with the saved normalized configuration. |
| `exportFull` | | Userscript-compatible `tl-autopilot-full` object |
| `previewConfigImport` | `file` as JSON text or an object and optional `choices` in the same format as `importConfig` | Read-only merge preview for the supplied choices, including final settings scope, target role when known, effective settings changes, and planned record and log writes. |
| `importConfig` | `file` as JSON text or an object. `choices: { settings, records, shared, template }` selects overwrites of customized settings and differing records. The first two entries are role ID lists. `overwriteSettings` selects all available settings when `choices` is omitted. `sourceFileName` records provenance. `expectedTargetRoleId` rejects a compact import if the previewed target role changed. | `changed`, `identical`, `report` (display lines), and `message`. A compact edit also returns the saved config fields at the top level. A full import reports `reloading`, `targetSettingsAvailable` when known, and `writeSummary` with counts for `settings`, `records`, `logs`, and a `scopeChanged` flag when it writes changes. |
| `quit` | | Flushes data, leaves the saved running flag alone, replies, then exits with code `0` |

When a full import or online core reload needs a fresh controller, the worker flushes and exits with code `75` if enabled or `76` if paused. Supervisors restart those workers immediately and pass the corresponding `autostart` value. Unexpected exits use crash backoff, which resets after ten continuous minutes online. Exit code `77` ends the worker slot. Once the supervisor is quitting, it does not restart workers.

Configuration edits and resets are available while a worker is offline, persist before the command succeeds, and apply to the active controller without a worker restart. `roleConfig` uses the core shared or per-role storage scope. The CLI editor excludes browser-only settings. `reconnect.enabled`, `reconnect.autoReload`, and `reconnect.maxReloadsPerHour` govern repeated action timeouts in the CLI. Transient socket recovery retries independently. `reconnect.reloadAfterSeconds` only controls browser page reloads. `logs.keepDays` controls CLI JSONL retention, while `logs.level` and `logs.showCount` only affect browser log presentation. The `storage.indexedDB` preference controls browser log storage. The CLI uses `market.bagScore`, `market.bagScoreType`, and `market.tipScore` for its item score display. Other market presentation preferences are browser-only.

The gjtl, tl, tl2, and tl3 domains use the same game server and role IDs. Full imports merge every role's settings, records, and logs by role ID, even before the account has loaded a role. A shared export provides settings for every role. Pristine local settings take the file's settings automatically. Differing records and customized settings follow the supplied choices. When the target role is known, the preview marks that role and reports whether its settings are present. Start the worker with `workerData.importOnly` for offline application. Set `previewOnly: true` inside `importOnly` to return a preview from saved storage without saving configuration. Both offline modes skip connection and saved relogin scheduling.

## Manual play

Only game-changing actions hold the autopilot back. The worker renews a five-second hold while such an action is pending and guarantees five seconds after its reply. Read-only requests for monster details, 秦皇队伍, potion lists, online players, rankings, or player details do not hold it back. Bare server texts `Success`, `Succeeded`, and `OK` are replaced by the action's client fallback text.

Navigation, role and screen changes, scrolling, opening details, help, palette browsing, and log-pane navigation send no yield message. Screen subscriptions still use `{ type: 'view' }`, and explicit read-only detail requests remain non-yielding. Legacy `{ type: 'input' }` messages are accepted as no-ops for compatibility.

Send `{ type: 'preparing', active: true }` while an overlay is preparing a game action, such as a confirmation card or a quantity or text input for a sale, purchase, chat message, or warehouse move. The first `true` starts a preparation lease. While active, the worker keeps `manualUntil` at least five seconds ahead, capped at two minutes from that first message. Repeated `true` messages do not restart the cap. Send `{ type: 'preparing', active: false }` when the overlay closes. The worker stops renewing the lease and keeps the autopilot held for five seconds after this message. Each overlay has its own two-minute cap.

Send `{ type: 'action', id, name, args }` with a unique reply ID. The normal response envelope has `ok: true` and `value: { ok, message, data }`. The inner `ok` records whether the operation was accepted. `data` is a small action-specific result or `null`. For battle commands it identifies the next battle frame as the source of confirmation. Ordinary game actions log their result as `手动：<操作>：<结果>`.

Tower actions return the same envelope and leave the autopilot switch alone. The tower confirmation leaves the manual preparation lease untouched. A successful preview returns `data: { quote, lines }`. The lines give the starting floor, fee, balance before and after payment, and equipment choice. Pass the quote back unchanged to confirm a start. An accepted start begins a sequence tracked by `status.tower` and by the worker's normal log messages. If an open round is found, the sequence uses the current gear and charges no fee. A paid start sends at most one entry command per confirmation.

For a stopped round, `previewTower` requests fresh status once. It returns a resume quote for the same open round, a restore quote when the run is closed and the role is in town with a profile to restore, or an ordinary start quote. `canResume` is a display hint based on the last known state. Confirm the quote through `startTower`, which rechecks status. Resume and restore neither send an entry command nor charge a fee. `stopTower` leaves the round open and sends no further challenges.

The worker checks guards against its current role, inventory and battle frame, and sends only known command types. Manual actions wait up to three seconds for an active autopilot step to settle, then recheck their guards. A longer hand-off returns `托管正在执行操作，请稍候`.

Manual and autopilot requests share a response conflict rule. An untagged waiter conflicts with every waiter of its response type. Requests that can receive an untagged snapshot use the same exclusive reservation. The worker applies the packet to state before completing a manual request, matches echoed IDs exactly, and accepts an untagged response only for its sole eligible waiter. An attributable `ERROR` completes the request with the server's message. The worker uses a 15-second wait where the browser has no response deadline. Read results and character updates go to the subscribed view. Confirmations and quantity prompts are part of the UI before an action is sent.

After an untagged read or a sale times out, its reservation blocks requests that could accept the same response. The reservation ends when the delayed reply arrives, the connection resets, or two minutes elapse after the timeout. Each reservation also has a hard expiry in case normal cleanup fails. Every sale gets its request ID before response reservation. The same ID goes to the waiter and outbound packet, so a matching late `SHOP_SELL_RESPONSE` releases its reservation. A reward-triggered sale keeps one pending scan while the response is reserved, then rechecks its candidates and logs if it drops the scan. The worker also tracks fire-and-forget commands that can emit a generic `ERROR` and resolves a waiter only when the error has a unique owner.

| Action | Args | Command |
| --- | --- | --- |
| `previewTower` | | Reads `TRIAL_COMMAND` status for a start, resume, or restore preview. |
| `startTower` | `quote` returned by `previewTower`, optional when resuming | Revalidates and starts, resumes, or restores the profile. |
| `stopTower` | | Stops tower automation without surrendering the run. |
| `startBattle`, `stopBattle` | | `COMBAT_START`, `COMBAT_STOP` |
| `queueSkill` | `skillId` | `COMBAT_QUEUE_SKILL` |
| `travel`, `goToMap` | `mapId` | `ENTER_MAP`. `goToMap` sends `COMBAT_STOP` and waits for idle first if needed. |
| `monsterDetails` | `mapId` and monster `refs: [{id, category}]` | `GET_MONSTER_TMPL` |
| `qinhuangBrowse`, `qinhuangStart`, `qinhuangLeave` | | `QINHUANG_COMMAND` with `BROWSE`, `START` or `LEAVE` |
| `qinhuangCreate` | `mapId`, `enterImmediately` | `QINHUANG_COMMAND` with `CREATE` |
| `qinhuangJoin` | `partyId` and optional selected `mapId` | `QINHUANG_COMMAND` with `JOIN` |
| `qinhuangSoloEnter`, `qinhuangSoloBattle` | `mapId` for entry | `ENTER_MAP` or `COMBAT_START` on floor one |
| `equip`, `takeOff` | `roleEquipId` | `EQUIP_ITEM` |
| `setEquipmentLock` | `roleEquipId`, `locked`, optional `kind: 'warehouse'` | `SET_EQUIPMENT_LOCK` |
| `levelUp` | | `LEVEL_UP` |
| `useItem` | `bagItemId` | `USE_ITEM`. Interrupted uses of item templates `98001` and `98002` retain the same request ID until a success acknowledges it. |
| `sellItem`, `deposit`, `withdraw` | `id`, `kind` (gear or stack), `count` for stacks | `SHOP_SELL`, `WAREHOUSE_DEPOSIT`, `WAREHOUSE_WITHDRAW` |
| `sellBatch` | `roleEquipIds`, `autoSale: true` for a confirmed auto-sale preview | `SHOP_SELL_BATCH`. Confirmed auto-sale batches remove newly saved gear before sending. |
| `potionList` | | `GET_POTION_LIST` |
| `previewAutoSale` | `settings` holds the displayed auto-sale rules | Local preview of unsaved gear. Returns `roleEquipIds`, `count`, and `proceeds` in `data`. Use those instance IDs with `autoSale: true` for the confirmed `sellBatch`. |
| `saveSettings` | `hp`, `mp`, `autoSell` | `UPDATE_SETTINGS`, preserving unrelated saved settings |
| `upgradeHeart` | `id`, `expectedLevel` | `UPGRADE_SKILL` with `upgrade` |
| `setStance`, `setRageSkill` | Skill `id`. Selecting the current skill clears it. | `UPGRADE_SKILL` with `stance` or `rage` |
| `upgradeLegacySkill` | `roleSkillId`, `expectedLevel` | Legacy `UPGRADE_SKILL` |
| `buyShopItem` | `shopItemId`, `count` | `SHOP_BUY` for ordinary shop items. Fashion and hair blueprints are read-only. |
| `marketRead` | `roleId`, `kind`, optional filters, page or listing `ref` | Manually request `list`, `inventory`, `mine`, `offers`, `legacyMine` or `legacyRecords`. Returns display rows with worker-generated references. |
| `marketQuote` | `roleId`, `operation`, selected row references, counts and listing terms as applicable | Local preview only. Returns `ticket`, `title` and `text` after validation. |
| `marketOrder` | `roleId`, `ticket`, `confirmed: true` | Recheck and send a single buy, create, offer, accept, cancel, withdraw or claim. No automatic retries. |
| `inlayGem` | `roleEquipId`, `gemBagItemId`, `charmBagItemId`, optional zero-based `gemSlotIndex` | `GEM_INLAY` for the first open socket. The worker checks the gem, equipment slot, charm and duplicate-type rule before sending. |
| `synthesizeGems` | `gemBagItemIds` and optional `charmBagItemId` | `GEM_SYNTH` for 2–5 matching gems below level 6. Repeated bag-item IDs consume multiple units from one stack. |
| `sendChat` | `content` and optionally one of `roleEquipId` or `bagItemId` | `CHAT_SEND` in `world` |
| `onlineList`, `leaderboard` | | `GET_ONLINE_LIST`, `GET_LEADERBOARD` |
| `playerDetail` | `roleId` | `GET_PLAYER_INFO` |
| `listPets` | none | Refresh carried pets without an automation hold |
| `setPetActive` | `roleId`, `petId`, `active`, `expectedActiveId` | Summon or recall |
| `setPetLock` | `roleId`, `petId`, `locked` | Set the lock explicitly |
| `feedPet` | `roleId`, `petId`, `expectedLevel`, `expectedExp`, `ownerLevel`, `mode`, `confirmed` | One level, maximum, or a cancellable series to 30 |
| `stopPetFeed` | none | Stop after the current request |
| `appraisePet` | `roleId`, `petId`, `expectedLevel`, `confirmed` | Appraise at the keeper for 10 silver |
| `renamePet`, `releasePet` | Confirmed pet, plus `name` for rename | Rename or permanently release a carried pet |
| `setPetPotion` | `roleId`, `expectedSettings`, `confirmed`, `enabled`, `threshold` | Save the character's auto-heal option and integer threshold of 1 to 99 |
| `raisePetRoot`, `learnPetSkill`, `rebirthPet` | Confirmed pet, `bagItemId`, `expectedMaterial` | Use one selected stack at the keeper, checking its binding and remaining quantity |
| `petBreedingList` | `roleId`, optional `petId`, `page`, `species`, `sex`, `minQuality`, `onlyCompatible` | Read one hall page |
| `petBreedingDetail` | `roleId`, optional `petId`, `listingId` | Read current partner details and remember the revision |
| `publishPetBreeding`, `updatePetBreeding` | Confirmed pet, `conditions` | Submit minimum quality, root, average and aptitude requirements |
| `startPetBreeding` | Confirmed pet, `listingId`, `revision` | Check the last detail and current eligibility before pairing |
| `soloPetBreeding`, `cancelPetBreeding`, `claimPetBreeding` | Confirmed pet | Use one cage, withdraw a waiting listing or collect a completed pairing |

A confirmed pet in the new care and breeding actions requires `roleId`, `petId`, `confirmed: true` and the view's `stamp` as `expectedPet`. The worker checks the selected pet and material again immediately before sending. The stamp covers the pet version and relevant attributes. An unchanged periodic refresh keeps it valid. Breeding hall read results are returned only to the requesting screen. Carried pets, boarded pets, free slots and available material stacks come from the character's pet view.

The pet screen uses the account worker's game role ID in addition to the client account ID. It sends one explicit request per action, identified by a request UUID. A failed or unconfirmed spend is not retried. The `to30` mode sends separate `one` requests and checks each new level before continuing. Leaving the pet screen, switching accounts, disconnecting or quitting cancels subsequent steps. A request already sent may still complete.

## Views

Send `{ type: 'view', screen, params }` to replace this worker's subscription. Use `screen: null` to unsubscribe. A worker can be playing or receiving packets without any view subscribed. Parameters are optional and screen-specific. A fresh subscription sends its first model even if the data matches the previous subscription.

- **`pets`**. While selected and online, the worker requests the list on entry and refreshes it every 15 seconds when available. The view provides carried pets, capacity, current owner resources, appraisal location, pending feed status and per-action unavailability reasons. List selections and confirmations use pet IDs, independent of row order and name. Appraisal and travel are separate confirmed actions.
- **`battle`**. `map`, `stage`, `partySize`, `battleSeconds`, `rates`, `player`, `party`, `monsters`, `skills`, `buffs`, `lastDrop`, and `death`. Unit rows contain identity, level, HP/MP resources (`current`, `max`, `percent`), rage and revival state. Battle units also expose converted `stunUntil`, `petPotionReadyAt`, and `qinhuangDanceEndsAt` timestamps plus `stunSeconds`, `petPotionSeconds`, and `qinhuangDanceSeconds` countdowns. Skills carry bar slot, ID, name, level, cooldown seconds, guard state, and queued flag. Buffs and all combat deadlines use the latest accepted frame's server clock offset. `lastDrop` contains the latest successful `COMBAT_REWARD` receipt with drops, shaped as `{ at, items }`. The core receives complete `COMBAT_STATE` packets and reconstructed delta frames for channel statistics. The worker's cached battle state and views omit `logs`. Optional `params.skillOrder` supplies the role's local order of skill IDs.
- **`maps`**. `currentMapId`, `battleStage`, `battleRunning`, `regions: [{ name, maps }]`. Each map includes level or level range, type, description, entry costs and owned counts, monsters, leaders, bosses, eligibility, and rates where measured. Monster reads update the map's detail rows.
- **`party`**. Current map, latest `parties` from BROWSE, and `myParty`. Party rows contain ID, leader, floor/map, member count, capacity, started and leader flags, and members when supplied. `floorEligibility[mapId].createReason` and each row's `joinReasons[mapId]` provide the same refusal text checked by manual create and join actions. An empty string means the action is available.
- **`role`**. `profile`, `attributes`, `worn`, `combatPower`, `currentExp`, `upgradeExp`, `canLevelUp`. The profile includes nickname, gender, level, sect, and HP/MP. The active battle player's effective attributes supply current and maximum HP/MP during combat. Attributes include base attack/defence, hit/dodge/critical, and elemental attack, resistance, and resistance-ignore fields. Worn rows carry slot and ordinal for equipment sharing a slot type.
- **`bag`**. `lists` contains `equipment`, `items`, `materials`, `warehouseEquipment`, and `warehouseItems`. Rows contain item/instance identity, count, price, quality tag, binding, level, enhancement, sockets, inscription, set, appraisal, lock, worn state, and use information. `hasGemSockets` identifies gear with sockets, including empty sockets, for sale confirmation. `capacity` carries limits and usage. `settings` holds `hp`, `mp`, `autoSell` and the potion catalogue.
- **`skills`**. `hearts` with level, cap, upgrade cost and availability, and learned/locked skill rows. `stance`, `rageSkill`, `movementPercent`, and `legacy` describe the role's selected abilities and any pre-heart skills.
- **`shop`**. `categories` with name and rows, including both category labels, name, item/shop IDs, price, currency type, description and required level.
- **`market`**. The view contains the active game role ID, currency balances and automated trading indicator. Only explicit market navigation requests the selected page. Market orders resolve the selected rows in the account worker. Purchases use the server's price and currency, and local inventory selections are checked again before sending. A newer query, an automated trade, leaving the screen or disconnecting invalidates the pending confirmation. Manual responses must match the request UUID and any role and action fields. Check the transaction records after a timeout.
- **`workshop`**. Send `params: { tab: 'inlay', equipmentId }` for inlay. Omitting the ID selects the first row, while a null or unavailable ID clears the selection. `inlay.equipment` lists equipment with an open socket, with `equipped`, `enhance`, quality, `gemSlots`, and `gemSlotIndex` for the first open socket. Only the row identified by `inlay.selectedEquipmentId` has `gems` ordered by the shared gem score. Send `params: { tab: 'synthesis' }` for `synthesis.gems`, which lists matching gems below level 6, including 冥石 and excluding 冥晶石. Gem rows include all attribute entries and `compatibleCharms`. Gem and charm stacks carry `bound` and `count`.
- **`social`**. `chat`, `system`, `online`, `leaderboard`, `playerDetail`, and `shareItems`. Histories deduplicate by ID and retain the 100 newest rows in chronological order. Leaderboard rows retain `isOnline`. The read-only `playerDetail` includes the queried `roleId`, `profile`, attributes, and `worn`, separate from the signed-in role.
- **`autopilot`**. `connection`, `enabled`, `busy`, `reason`, `rates`, `log: { entries, cursor }`, `plan` (available while paused), `statistics`, and the saved `config` snapshot. `configEditor.candidates` maps each game-data-backed setting path to named `{ id, name }` choices. Unloaded ID-list sources omit the path. `configEditor.trade` carries `loaded`, `bagItems`, and `warehouseItems` for rule editing. Logs are newest first, at most 50 per page. Send `params: { cursor, query, level }` to page or filter. A null or omitted cursor requests the latest page. The returned cursor locates older entries, or is null when there are none. The statistics summary contains current hour, previous hour, today, recent, last 24 hours, and per-map totals.
