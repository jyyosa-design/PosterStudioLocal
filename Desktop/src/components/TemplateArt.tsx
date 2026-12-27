import { useState } from 'react';
import type { Template } from '@poster/design-schema';
import { TemplatePreview } from './TemplatePreview';

export function sortTemplates(items: Template[]) {
  // Interleave the older collections, keeping the author's order within each style.
  const counts = new Map<string, number>();
  return items
    .map((item) => {
      if (item.id.startsWith('builtin-studio-')) return { item, rank: 0 };
      if (!item.id.startsWith('builtin-')) return { item, rank: 1 };
      const rank = counts.get(item.style) ?? 2;
      counts.set(item.style, rank + 1);
      return { item, rank };
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item);
}
export function TemplateArt({ template }: { template: Template }) {
  const [failed, setFailed] = useState(false);
  const { width, height } = template.design.canvas;
  // Only immutable built-ins have a pre-rendered preview. A project is always
  // rendered from its own document, including after template edits.
  if (template.id.startsWith('builtin-studio-') && !failed)
    return (
      <img
        src={'/previews/' + template.id + '.webp'}
        className="design-preview"
        style={{ objectFit: 'contain' }}
        loading="lazy"
        width={width}
        height={height}
        alt={template.name}
        onError={() => setFailed(true)}
      />
    );
  return <TemplatePreview design={template.design} />;
}
