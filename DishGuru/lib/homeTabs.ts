type HomeTabKey = 'dishes' | 'restaurants';

type Listener = (tab: HomeTabKey) => void;

const listeners = new Set<Listener>();
let currentHomeTab: HomeTabKey = 'dishes';

export function subscribeHomeTab(listener: Listener) {
  listeners.add(listener);
  listener(currentHomeTab);
  return () => {
    listeners.delete(listener);
  };
}

export function publishHomeTab(tab: HomeTabKey) {
  currentHomeTab = tab;
  listeners.forEach((listener) => {
    try {
      listener(tab);
    } catch {
      // Ignore listener failures so one bad subscriber doesn't break tab sync.
    }
  });
}

export function getCurrentHomeTab() {
  return currentHomeTab;
}

export type { HomeTabKey };
