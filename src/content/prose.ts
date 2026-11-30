export interface ProseSection { h: string; p: string[]; list?: string[] }
export interface ProseDoc { title: string; lede: string; sections: ProseSection[] }
