import { createResize, definePrimitive, type ResizeBox, type ResizeDraft } from '@ui-sdk/core';
import { initialWidth, largeStep, maxWidth, minWidth, paintWidth, panelLabel, persistWidth, restoreWidth, size, smallStep, type Side } from './workspace';

const box = (width: number): ResizeBox => ({ x: 0, y: 0, width, height: 1 });
const handle = (side: Side) => side === 'right' ? 'w' : 'e';

export const splitter = definePrimitive({
  name: 'lab-splitter',
  options: { side: 'string' },
  state: (_options: { side?: Side }) => ({ width: initialWidth, draft: null as ResizeDraft | null }),
  live: ['draft'],
  api: (context) => {
    const resize = createResize(context, {
      boxes: (state) => ({ panel: box(state.width) }),
      draft: 'draft',
      min: () => ({ width: minWidth, height: 1 }),
      max: () => ({ width: maxWidth, height: 1 }),
      step: () => smallStep,
      largeStep: () => largeStep,
      label: () => panelLabel(context.options().side ?? 'left'),
      set: ({ panel }) => {
        const width = size(panel.width);
        context.store.set({ width });
        const el = context.element('root');
        if (el) persistWidth(el, context.options().side ?? 'left', width);
        return true;
      },
    });

    return {
      resize,
      side: () => context.options().side ?? 'left',
      setWidth(width: number) {
        return resize.resizeTo('panel', box(size(width)));
      },
    };
  },
  slots: (slot) => ({
    root: slot({
      role: 'separator',
      attrs: (state, { api }) => ({
        tabindex: '0',
        'aria-label': panelLabel(api.side()),
        'aria-controls': `pane-${api.side()}`,
        'aria-orientation': 'vertical',
        'aria-valuemin': String(minWidth),
        'aria-valuemax': String(maxWidth),
        'aria-valuenow': String(api.resize.box(state, 'panel').width),
      }),
      bind: (el, part) => {
        const side = part.api.side();
        part.store.set({ width: restoreWidth(el, side) });
        const paint = () => {
          const width = part.api.resize.box(part.store.get(), 'panel').width;
          paintWidth(el, side, width);
          el.setAttribute('aria-valuenow', String(width));
        };
        paint();
        return part.store.subscribe(paint);
      },
      on: {
        keydown(event, { api }) {
          if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            api.setWidth(event.key === 'Home' ? minWidth : maxWidth);
          } else {
            api.resize.keydown(event, 'panel', handle(api.side()));
          }
        },
        pointerdown(event, { api, el }) {
          if (!el) return;
          el.focus({ preventScroll: true });
          api.resize.pointerdown(event, 'panel', handle(api.side()), el);
        },
      },
    }),
  }),
  agent: { actions: ['setWidth'] },
});
