import { isStyleModule, sha256 } from './inventory.mjs';

export function noticeTrace(outputs) {
  return {
    name: 'labsound:notice-provenance',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const cssSources = new Map();
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk') continue;
          const styles = chunk.moduleIds.filter(isStyleModule);
          for (const file of chunk.viteMetadata?.importedCss ?? []) {
            const ids = cssSources.get(file) ?? new Set();
            for (const style of styles) ids.add(style);
            cssSources.set(file, ids);
          }
        }
        for (const output of Object.values(bundle)) {
          const isChunk = output.type === 'chunk';
          let ids;
          if (isChunk) {
            ids = Object.entries(output.modules)
              .filter(([, info]) => info.renderedLength > 0).map(([id]) => id);
            // A pure re-export can have an entry module and no rendered modules.
            if (!ids.length && output.facadeModuleId) ids.push(output.facadeModuleId);
          } else {
            ids = [...new Set([...output.originalFileNames, ...(cssSources.get(output.fileName) ?? [])])];
          }
          outputs.push({
            file: output.fileName,
            hash: sha256(isChunk ? output.code : output.source),
            isChunk,
            ids,
          });
        }
      },
    },
  };
}
