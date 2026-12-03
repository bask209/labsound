import '@ui-sdk/web/input';
import { createAgent, registerTools } from '@ui-sdk/web/agent';

const fileName = 'mock-private-take-384.flac';
const assignment = 'mock-abx-assignment-B-791';
const fixtures = document.createElement('section');
fixtures.setAttribute('aria-label', 'Synthetic agent test data');
fixtures.innerHTML = `
  <ui-input data-agent-secret>
    <input type="text" aria-label="Mock private file name" value="${fileName}" readonly>
  </ui-input>
  <div data-agent-hidden>
    <ui-input><input type="text" aria-label="Mock hidden ABX assignment" value="${assignment}" readonly></ui-input>
  </div>
`;
document.querySelector('main')!.append(fixtures);

const publicPickers = new Set(['Library sample', 'Codec', 'Playback device (mock)']);
const agent = createAgent({
  allow: ({ component, label, action, confirm }) =>
    !confirm && component === 'select' && label !== undefined && publicPickers.has(label) && action === 'setValue',
});
const unregister = registerTools(agent, { allow: () => false });
const modelContext = (document as Document & { modelContext?: { registerTool?: unknown } }).modelContext;

Object.assign(window, {
  labsoundUisdkAgent: {
    snapshot: agent.snapshot,
    query: agent.query,
    act: agent.act,
    webMcpAvailable: typeof modelContext?.registerTool === 'function',
  },
});

import.meta.hot?.dispose(() => {
  unregister();
  fixtures.remove();
  Reflect.deleteProperty(window, 'labsoundUisdkAgent');
});
