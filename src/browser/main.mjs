import { TLPolicy } from '../core/policy.mjs';
import { TLRuntime } from '../core/runtime.mjs';
import { TLPage } from './page.mjs';
import './page-host.mjs';
import { TLUpdates } from './updates.mjs';
import { TLPanel } from './panel.mjs';

  if (
    location.protocol === 'https:' &&
    ((location.hostname === 'gjtl.jayczee.top' && location.port === '') ||
      (location.hostname === 'tl.jayczee.top' && location.port === '1212') ||
      (location.hostname === 'tl2.jayczee.top' && location.port === '11212') ||
      (location.hostname === 'tl3.jayczee.top' && location.port === '11212')) &&
    window.top === window
  ) {
    if (window.__TL_AUTOPILOT_INSTALLED__) {
      TLPage.showConflictNotice(window, document);
      return;
    }
    window.__TL_AUTOPILOT_INSTALLED__ = true;
    const controller = new TLRuntime.Controller();
    controller.updates = new TLUpdates.Checker(controller);
    const panel = new TLPanel.Panel(controller);
    controller.filler = new TLPage.Filler(controller);
    controller.filler.start();
    controller.updates.onChange = () => controller.paint();
    controller.updates.start();
    window.TLAutopilot = Object.freeze({
      start: () => controller.start(),
      pause: () => controller.pause(undefined, true),
      stopBattle: () => controller.stopBattle(),
      preview: () => controller.preview(),
      status: () => controller.status(),
      getConfig: () => TLPolicy.clone(controller.prefs),
      setConfig: (v) => controller.updateConfig(v),
    });
  }
