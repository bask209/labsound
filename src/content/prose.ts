export interface ProseSection {
  h: string; p: string[]; list?: string[];
  /** Lightest detail level that shows this section (CSS-gated, see src/styles/depth.css). Paragraphs may contain $…$ formulas. */
  depth?: 'understand' | 'investigate';
}
export interface ProseDoc { title: string; lede: string; sections: ProseSection[] }
