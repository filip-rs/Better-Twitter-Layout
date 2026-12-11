/** Services shared by the UI components. */
import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { ActionWorker } from '../actions/worker';
import type { SeenStore } from '../seen/seenStore';
import type { Settings } from '../settings';
import type { Media } from '../timeline/model';
import type { TimelineDriver } from '../timeline/driver';
import type { FeedStore } from '../timeline/store';
import type { XPosedBridge } from '../xposed/bridge';
import type { SeenTracker } from './seenTracker';

export interface Expanded {
  itemKey: string;
  postId: string;
  reply: boolean;
  /** Bumped on each open so re-opening re-creates the frame. */
  nonce: number;
}

export interface Ui {
  store: FeedStore;
  driver: TimelineDriver;
  seen: SeenStore;
  tracker: SeenTracker;
  worker: ActionWorker;
  xposed: XPosedBridge;
  settings: Settings;
  expanded: Expanded | null;
  expand(itemKey: string, postId: string, reply?: boolean): void;
  collapse(): void;
  openLightbox(media: Media[], index: number): void;
  toast(msg: string): void;
  go(path: string): void;
}

export const UiContext = createContext<Ui>(null as unknown as Ui);
export const useUi = () => useContext(UiContext);

/** Re-render whenever a store-like object emits. `subscribe` is read once, on mount. */
export function useSubscription(subscribe: (fn: () => void) => () => void): number {
  const [v, setV] = useState(0);
  useEffect(() => subscribe(() => setV((x) => x + 1)), []);
  return v;
}
