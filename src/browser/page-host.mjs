import { TLRuntime } from '../core/runtime.mjs';
import { TLPage } from './page.mjs';

  // The game page as the core's host. The getters read the page's objects on every use.
  TLRuntime.useHost({
    get storage() { return localStorage; },
    get session() { return sessionStorage; },
    get indexedDB() { return typeof indexedDB === 'undefined' ? null : indexedDB; },
    get IDBKeyRange() { return typeof IDBKeyRange === 'undefined' ? null : IDBKeyRange; },
    get locks() { return typeof navigator === 'undefined' ? undefined : navigator.locks; },
    get site() { return location.host; },
    logCredentials() {
      let auth, session;
      try {
        auth = TLPage.page.stores().get('auth')?.credentials;
      } catch {}
      try {
        session = JSON.parse(sessionStorage.getItem('game_session'));
      } catch {}
      return { values: [auth?.password, auth?.sessionToken, session?.sessionToken] };
    },
    reload() { location.reload(); },
    onExit(fn) { window.addEventListener('pagehide', fn); },
    // The player's own clicks and keys hold the autopilot back for 5 seconds; a page shown again ticks at once.
    watch(controller) {
      controller.warehouseShortcuts ||= new TLPage.WarehouseShortcuts(controller);
      controller.warehouseShortcuts.start();
      for (const type of ['pointerdown', 'keydown'])
        document.addEventListener(
          type,
          (e) => {
            if (e.isTrusted && !e.composedPath().some((el) => el?.id === 'tl-autopilot-host' || el?.id === 'tl-disguise-host'))
              controller.manualUntil = Math.max(controller.manualUntil, Date.now() + 5000);
          },
          true,
        );
      document.addEventListener('visibilitychange', () => {
        if (controller.enabled) controller.tick().catch(() => {});
      });
      if (TLRuntime.features.towerRun) {
        window.addEventListener('storage', (event) => {
          const roleId = Number(controller.bridge.character()?.role?.id);
          if (roleId && event.key === TLRuntime.taggedKey('towerStop', roleId)) controller.timer?.soon?.(0);
        });
      }
    },
    market(controller) { return new TLPage.MarketScore(controller); },
    page: TLPage.page,
  });
