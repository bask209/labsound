import type { ComponentChildren, ComponentType } from 'preact';
import type { Side } from './workspace';

export function Workspace({ Splitter, files, plot, inspector }: {
  Splitter: ComponentType<{ side: Side }>;
  files?: ComponentChildren;
  plot?: ComponentChildren;
  inspector?: ComponentChildren;
}) {
  return <div class="workspace-scroll">
    <div class="workspace">
      <section id="pane-left" class="panel" aria-labelledby="files-title">
        <h2 id="files-title">Library files</h2>
        {files}
      </section>
      <Splitter side="left" />
      <section id="pane-plot" class="panel" aria-labelledby="plot-title">
        <h2 id="plot-title">Spectrogram</h2>
        {plot}
      </section>
      <Splitter side="right" />
      <section id="pane-right" class="panel" aria-labelledby="inspector-title">
        <h2 id="inspector-title">Inspector</h2>
        {inspector}
      </section>
    </div>
  </div>;
}
