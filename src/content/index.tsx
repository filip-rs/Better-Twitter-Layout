/**
 * Content script entry (isolated world, document_start, every x.com frame).
 * Picks a mode from the frame we're in:
 *   top    → the normal tab: our nav + grid
 *   embed  → an inline thread iframe under a card    } both driven from the top window,
 *   worker → the hidden iframe for like/repost/bookmark } nothing to do in the frame itself
 */
import { render } from 'preact';
import { FRAME_ATTR, THREAD_PREFIX, WORKER_NAME } from '../shared/frames';
import { ActionWorker } from './actions/worker';
import { HOOK_ATTR } from '../shared/protocol';
import { onCapture, onOtherOp } from './bridge';
import { count, log } from './log';
import { SeenStore } from './seen/seenStore';
import { XPosedBridge } from './xposed/bridge';
import { settings } from './settings';
import { TimelineDriver } from './timeline/driver';
import { FeedStore } from './timeline/store';
import { App, viewState } from './ui/App';
import { SeenTracker } from './ui/seenTracker';
import css from './ui/styles.css';

type Mode = 'top' | 'embed' | 'worker' | 'other';

/** Our iframe element's marker. Unlike window.name, the page inside can't change it. */
function frameKind(): string | null {
  try {
    return window.frameElement?.getAttribute(FRAME_ATTR) ?? null;
  } catch {
    return null; // cross-origin parent
  }
}

function detectMode(): Mode {
  if (window.top === window) return 'top';
  const kind = frameKind();
  if (kind === 'thread' || window.name.startsWith(THREAD_PREFIX)) return 'embed';
  if (kind === 'worker' || window.name === WORKER_NAME) return 'worker';
  return 'other';
}

function whenBody(fn: () => void) {
  if (document.body) fn();
  else document.addEventListener('DOMContentLoaded', fn, { once: true });
}

function initTop() {
  const seen = new SeenStore(
    {
      get: () => browser.storage.local.get(null),
      set: (items) => browser.storage.local.set(items),
      remove: (keys) => browser.storage.local.remove(keys),
    },
    () => settings.value.persistSeen,
  );
  const store = new FeedStore(seen);
  const driver = new TimelineDriver(store, {
    atTop: () => viewState.atTop(),
    freezeSeen: () => settings.value.seenMode !== 'off',
    bindings: {
      load: async () => ((await browser.storage.local.get('tabBindings')).tabBindings ?? {}) as Record<string, string>,
      save: (tabBindings) => void browser.storage.local.set({ tabBindings }).catch(() => {}),
    },
  });

  // Register before anything async: X starts fetching the timeline right away.
  // Captures are queued until settings + seen history are loaded.
  const queue: [Parameters<TimelineDriver['handleCapture']>[0], string][] = [];
  let ready = false;
  onCapture((meta, body) => {
    if (ready) driver.handleCapture(meta, body);
    else queue.push([meta, body]);
  });

  onOtherOp((name) => count(`other:${name}`));

  const boot = Promise.all([settings.load(), seen.load(), driver.loadBindings()])
    .catch((err) => log('init', `storage failed: ${(err as Error).message}`))
    .then(() => {
      ready = true;
      for (const [meta, body] of queue.splice(0)) driver.handleCapture(meta, body);
    });

  whenBody(() => {
    void boot.then(() => {
      const host = document.createElement('div');
      host.id = 'neo-root';
      host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:1000;';
      document.body.appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = css;
      shadow.appendChild(style);
      const mount = document.createElement('div');
      shadow.appendChild(mount);
      const services = {
        store,
        driver,
        seen,
        tracker: new SeenTracker(seen),
        worker: new ActionWorker(),
        xposed: new XPosedBridge(() => settings.value.xposed),
      };
      render(<App services={services} host={host} />, mount);
      log('init', `NeoTwitter ${browser.runtime.getManifest().version} mounted; page hook ${document.documentElement.hasAttribute(HOOK_ATTR) ? 'active' : 'MISSING'}`);
    });
  });

  // Flush seen history when the tab goes away.
  window.addEventListener('pagehide', () => void seen.flush());
}

const mode = detectMode();
document.documentElement.setAttribute('data-neo', mode);
if (mode === 'top') initTop();
