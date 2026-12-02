import { createViewport, definePrimitive, type Viewport as CoreView } from '@ui-sdk/core';
import { boundedView, homeView, maxZoom } from './coordinates';
import { bindViewportKeys, publishView, selectionDrag } from './viewport-input';

export const spectrogramViewport = definePrimitive({
  name: 'lab-viewport',
  state: () => ({ viewport: homeView }),
  live: ['viewport'],
  api: (context) => {
    const viewport = createViewport(context, {
      key: 'viewport',
      surface: () => context.element('root'),
      minZoom: () => 1,
      maxZoom: () => maxZoom,
      set(next: CoreView) {
        const el = context.element('root');
        if (!el) return false;
        const { width, height } = el.getBoundingClientRect();
        context.store.set({ viewport: boundedView(next, width, height) });
        return true;
      },
    });
    return { viewport };
  },
  slots: (slot) => ({
    root: slot({
      role: 'region',
      attrs: () => ({
        tabindex: '0',
        'aria-label': 'Spectrogram viewport',
        'aria-describedby': 'plot-help',
      }),
      bind: (el, part) => {
        const { viewport } = part.api;
        const unbindKeys = bindViewportKeys(el, {
          get: viewport.get,
          set: viewport.setViewport,
          pan: viewport.panBy,
          zoom: (factor, at) => {
            const rect = el.getBoundingClientRect();
            viewport.zoomBy(factor, { x: at.x + rect.left, y: at.y + rect.top });
          },
        });
        const unsubscribe = part.store.subscribe(() => publishView(el, viewport.get()));
        return () => {
          unbindKeys();
          unsubscribe();
        };
      },
      on: {
        pointerdown(event, { api, el }) {
          if (!el || selectionDrag(el, event)) return;
          el.focus({ preventScroll: true });
          api.viewport.pointerdown(event);
        },
      },
    }),
  }),
  agent: { actions: [] },
});
