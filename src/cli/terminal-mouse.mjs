import { PassThrough } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

export const MOUSE_REPORTING_ON = '\u001b[?1000h\u001b[?1002h\u001b[?1003h\u001b[?1006h';
export const MOUSE_REPORTING_OFF = '\u001b[?1000l\u001b[?1002l\u001b[?1003l\u001b[?1006l';

const MAX_PENDING_REPORT = 64;
const ESCAPE_PREFIX_DELAY = 40;
const MOUSE_FRAME_INTERVAL = Math.ceil(1000 / 30);

function isPartialMouseReport(value) {
  return /^\u001b\[<(?:\d*(?:;\d*(?:;\d*(?:[Mm])?)?)?)?$/u.test(value);
}

function possibleReportPrefixLength(value) {
  if (value.endsWith('\u001b')) return 1;
  if (value.endsWith('\u001b[')) return 2;
  return 0;
}

function terminalInput(input, output) {
  const subscribers = new Set();
  const decoder = new StringDecoder('utf8');
  const forwarded = new PassThrough();
  forwarded.isTTY = true;
  forwarded.setRawMode = (enabled) => input.setRawMode(enabled);

  let pending = '';
  const inputQueue = [];
  let enabled = false;
  let disposed = false;
  let escapeTimer = null;
  let drainHandle = null;
  let motionTimer = null;
  let pendingMotion = null;
  const previousRawMode = Boolean(input.isRaw);
  const wasFlowing = input.readableFlowing === true;

  function publish(event) {
    for (const subscriber of subscribers) subscriber(event);
  }

  function drainInput() {
    if (disposed || !inputQueue.length) return;
    if (inputQueue[0].type === 'text') {
      let text = '';
      while (inputQueue[0]?.type === 'text') text += inputQueue.shift().value;
      forwarded.write(text);
      scheduleInputDrain();
      return;
    }

    const { event } = inputQueue.shift();
    publish(event);
    scheduleInputDrain();
  }

  function scheduleInputDrain() {
    if (disposed || drainHandle || !inputQueue.length) return;
    if (inputQueue[0].type === 'text') {
      drainInput();
      return;
    }
    drainHandle = setImmediate(() => {
      drainHandle = null;
      drainInput();
    });
  }

  function flushMotion() {
    if (motionTimer) clearTimeout(motionTimer);
    motionTimer = null;
    if (!pendingMotion) return;
    inputQueue.push({ type: 'mouse', event: pendingMotion });
    pendingMotion = null;
    scheduleInputDrain();
  }

  function queueMouse(event) {
    if (event.motion) {
      pendingMotion = event;
      if (!motionTimer) {
        motionTimer = setTimeout(() => {
          motionTimer = null;
          flushMotion();
        }, MOUSE_FRAME_INTERVAL);
        motionTimer.unref?.();
      }
      return;
    }

    flushMotion();
    inputQueue.push({ type: 'mouse', event });
    scheduleInputDrain();
  }

  function queueText(value) {
    if (!value) return;
    flushMotion();
    inputQueue.push({ type: 'text', value });
    scheduleInputDrain();
  }

  function flushMouseReports() {
    let readFrom = 0;
    let remaining = '';
    let visibleInput = '';
    const inputEvents = [];

    function queueVisibleInput() {
      if (!visibleInput) return;
      inputEvents.push({ type: 'text', value: visibleInput });
      visibleInput = '';
    }

    while (readFrom < pending.length) {
      const start = pending.indexOf('\u001b[<', readFrom);
      if (start < 0) {
        const suffixLength = possibleReportPrefixLength(pending.slice(readFrom));
        const safeEnd = pending.length - suffixLength;
        visibleInput += pending.slice(readFrom, safeEnd);
        remaining = pending.slice(safeEnd);
        break;
      }

      visibleInput += pending.slice(readFrom, start);
      const candidate = pending.slice(start);
      const match = /^\u001b\[<(\d+);(\d+);(\d+)([Mm])/u.exec(candidate);
      if (match) {
        queueVisibleInput();
        const button = Number(match[1]);
        const wheel = (button & 64) !== 0;
        const wheelButton = button & 3;
        inputEvents.push({ type: 'mouse', event: {
          button,
          x: Number(match[2]),
          y: Number(match[3]),
          release: match[4] === 'm',
          motion: (button & 32) !== 0,
          wheel,
          direction: wheel ? ['up', 'down', 'left', 'right'][wheelButton] : null,
          shift: (button & 4) !== 0,
          alt: (button & 8) !== 0,
          ctrl: (button & 16) !== 0,
        } });
        readFrom = start + match[0].length;
        continue;
      }

      if (candidate.length <= MAX_PENDING_REPORT && isPartialMouseReport(candidate)) {
        remaining = candidate;
        break;
      }

      visibleInput += candidate[0];
      readFrom = start + 1;
    }

    if (readFrom >= pending.length) remaining = '';
    queueVisibleInput();
    pending = remaining;
    for (const event of inputEvents) {
      if (event.type === 'text') queueText(event.value);
      else queueMouse(event.event);
    }

    if (escapeTimer) clearTimeout(escapeTimer);
    escapeTimer = null;
    if (pending === '\u001b' || pending === '\u001b[') {
      escapeTimer = setTimeout(() => {
        escapeTimer = null;
        if (disposed || !pending) return;
        queueText(pending);
        pending = '';
      }, ESCAPE_PREFIX_DELAY);
      escapeTimer.unref?.();
    }
  }

  function onData(chunk) {
    if (disposed) return;
    pending += typeof chunk === 'string' ? chunk : decoder.write(chunk);
    flushMouseReports();
  }

  function enable() {
    if (disposed || enabled) return;
    enabled = true;
    output.write(MOUSE_REPORTING_ON);
  }

  function disable() {
    if (!enabled) return;
    enabled = false;
    try {
      output.write(MOUSE_REPORTING_OFF);
    } catch {
      // Best effort during terminal teardown.
    }
  }

  function dispose() {
    if (disposed) return;
    disable();
    disposed = true;
    if (escapeTimer) clearTimeout(escapeTimer);
    if (motionTimer) clearTimeout(motionTimer);
    if (drainHandle) clearImmediate(drainHandle);
    for (const queued of inputQueue) {
      if (queued.type === 'text') forwarded.write(queued.value);
    }
    if (pending) forwarded.write(pending);
    const unfinishedCharacter = decoder.end();
    if (unfinishedCharacter) forwarded.write(unfinishedCharacter);
    pending = '';
    pendingMotion = null;
    input.off('data', onData);
    try {
      input.setRawMode(previousRawMode);
    } catch {
      // The terminal may already be unavailable during process shutdown.
    }
    if (wasFlowing) input.resume();
    else input.pause();
    forwarded.end();
  }

  input.on('data', onData);
  input.resume();

  return {
    stdin: forwarded,
    mouse: {
      subscribe(handler) {
        subscribers.add(handler);
        return () => subscribers.delete(handler);
      },
    },
    enable,
    disable,
    dispose,
  };
}

export function createTerminalMouse(input, output) {
  const canReportMouse = input?.isTTY && output?.isTTY &&
    typeof input.on === 'function' && typeof input.resume === 'function' &&
    typeof input.pause === 'function' && typeof input.setRawMode === 'function' &&
    typeof output.write === 'function';
  if (canReportMouse) return terminalInput(input, output);

  const mouse = { subscribe: () => () => {} };
  return {
    stdin: input,
    mouse,
    enable() {},
    disable() {},
    dispose() {},
  };
}
