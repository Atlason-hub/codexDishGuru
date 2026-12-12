type OpenListener = () => void;
type VisibilityListener = (visible: boolean) => void;
type AnchorListener = (bottom: number) => void;

const openListeners = new Set<OpenListener>();
const visibilityListeners = new Set<VisibilityListener>();
const anchorListeners = new Set<AnchorListener>();
let bottomNavigationAnchor = 78;

function notifySafely<T>(listeners: Set<(value: T) => void>, value: T) {
  listeners.forEach((listener) => {
    try {
      listener(value);
    } catch {
      // One stale UI listener must not prevent the remaining navigation updates.
    }
  });
}

export function requestHeaderMenuOpen() {
  notifySafely(visibilityListeners, true);
  openListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore stale screen listeners during route transitions.
    }
  });
}

export function subscribeHeaderMenuOpen(listener: OpenListener) {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

export function publishHeaderMenuVisibility(visible: boolean) {
  notifySafely(visibilityListeners, visible);
}

export function publishBottomNavigationAnchor(bottom: number) {
  if (!Number.isFinite(bottom) || bottom <= 0) return;
  bottomNavigationAnchor = bottom;
  notifySafely(anchorListeners, bottom);
}

export function getBottomNavigationAnchor() {
  return bottomNavigationAnchor;
}

export function subscribeBottomNavigationAnchor(listener: AnchorListener) {
  anchorListeners.add(listener);
  listener(bottomNavigationAnchor);
  return () => {
    anchorListeners.delete(listener);
  };
}

export function subscribeHeaderMenuVisibility(listener: VisibilityListener) {
  visibilityListeners.add(listener);
  return () => {
    visibilityListeners.delete(listener);
  };
}
