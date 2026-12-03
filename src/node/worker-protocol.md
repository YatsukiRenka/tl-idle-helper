# Account worker messages

Start `worker.mjs` with `workerData: { account, home }`. The worker owns its account's connection, controller, and files. Messages use structured clone.

## Worker to main

- `{ type: 'status', status }` is a changed snapshot, published at most four times per second. `status` contains `connection: { state, message }`, `role: { id, name, level, sect, mapId, mapName } | null`, `enabled`, `busy`, `reason`, `battle: { stage, party, hpPct, mpPct }`, `rates`, and `version` (the script version). `party` is the member count. HP and MP are whole percentages or `null` when unavailable. The connection states are `connecting`, `login`, `entering`, `online`, `recovering`, `revoked`, `failed`, and `stopped`.
- `rates` is `null` below one minute of sampled wall time. It uses the core's `summary().recent` bucket. The numeric fields are `exp`, `gold` (drops plus sales), `net` (gold less potion costs), `kills`, and `potion` (cost), all per hour. Money is in copper.
- `{ type: 'log', entry }` carries each new core log entry, including connection transitions. Entry fields are `at` (epoch milliseconds), `time`, `role`, `level`, and `text`. Use this stream for a complete chronological display of connection transitions.
- `{ type: 'reply', id, ok: true, value }` or `{ type: 'reply', id, ok: false, error }` answers a command. `error` is a string.
- `{ type: 'fatal', error }` precedes a worker crash when it can report one. The supervisor should also handle worker errors and unexpected exits.

## Main to worker

Send `{ type: 'command', id, name, args }` with a unique `id` for each pending command. `args` is an optional object. Commands execute in receive order.

| Command | Arguments | Result |
| --- | --- | --- |
| `start` | | Whether the controller is enabled |
| `pause` | Optional `reason` string | Whether the controller is enabled |
| `stopBattle` | | Whether the game accepted the stop attempt or was already idle |
| `preview` | | Core plan preview |
| `status` | | Current status snapshot |
| `statistics` | | Core statistics summary, or `null` before role load |
| `inventory` | | `inventoryCapacity`, `bagItems`, `equipments`, `warehouseItems`, `warehouseEquips` |
| `getConfig`, `exportConfig` | | Current plain configuration object |
| `setConfig` | `config` | Normalized saved configuration |
| `exportFull` | | Userscript-compatible `tl-autopilot-full` object |
| `importConfig` | `file` as JSON text or an object. Optional `choices: { settings, records }` with lists of role IDs for full-import overwrites | Updated plain config or `{ reloading: true }` for a full import |
| `quit` | | Flushes data, leaves the saved running flag alone, replies, then exits with code `0` |

When a full import or online core reload needs a fresh controller, the worker flushes and exits with code `75` if enabled or `76` if paused. Supervisors restart those workers immediately and pass the corresponding `autostart` value. Unexpected exits use crash backoff. Once the supervisor is quitting, it does not restart workers.
