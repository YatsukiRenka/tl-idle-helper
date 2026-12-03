export const VIEW_SCREENS = new Set(['battle', 'maps', 'party', 'role', 'bag', 'skills', 'shop', 'social', 'autopilot']);

export function createViewPublisher(build, send, { now = Date.now, onError = () => {} } = {}) {
  let selected = null;

  function update() {
    const view = selected;
    if (!view || view.building) return;
    const at = now();
    if (at - view.last < 250) return;
    const immediate = view.last === -Infinity;
    view.last = at;

    function publish(model) {
      view.building = false;
      if (selected !== view || !model) return;
      const { logs, logHistory, ...display } = model;
      const fingerprint = JSON.stringify(view.screen === 'battle' ? display : model);
      const hasBattleLog = view.screen === 'battle' && (logs?.length || logHistory !== undefined);
      if (!immediate && fingerprint === view.fingerprint && !hasBattleLog) return;
      view.fingerprint = fingerprint;
      view.error = null;
      view.last = now();
      send({ type: 'view', screen: view.screen, model });
    }
    function failed(error) {
      view.building = false;
      if (selected !== view || view.error === error.message) return;
      view.error = error.message;
      onError(error);
    }

    try {
      const result = build(view.screen, view.params, at, immediate);
      if (result?.then) {
        view.building = true;
        void result.then(publish).catch(failed);
      } else publish(result);
    } catch (error) {
      failed(error);
    }
  }

  return {
    select(screen, params = {}) {
      selected = screen == null ? null : { screen, params, last: -Infinity };
      update();
    },
    update,
  };
}
