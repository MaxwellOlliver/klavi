/** Song select's list: row spacing, the extra gap either side of the selected row, row height and end padding (px). */
export const LIST_METRICS = { pitch: 74, gap: 12, row: 66, pad: 10 } as const;

export interface SongListLayout {
  /** Top of each row in the list's own pixels (rows can be above or below the visible part). */
  tops: number[];
  /** Rows are hidden above or below what's visible, so that edge fades out. */
  moreAbove: boolean;
  moreBelow: boolean;
}

/**
 * Rows run from the top like a normal list. When there are more than fit,
 * the list scrolls to keep the selected row centred, but never past its
 * first or last row, so a short list starts at the top instead of floating
 * in the middle.
 */
export function songListLayout(count: number, selected: number, height: number): SongListLayout {
  const { pitch, gap, row, pad } = LIST_METRICS;
  // The selected row gets `gap` of extra room above and below it.
  const contentTop = (i: number) => pad + i * pitch + (selected >= 0 && i > selected ? 2 * gap : i === selected ? gap : 0);
  const total = count === 0 ? 0 : contentTop(count - 1) + row + (count - 1 === selected ? gap : 0) + pad;
  const maxScroll = Math.max(0, total - height);
  const wanted = selected >= 0 ? contentTop(selected) + row / 2 - height / 2 : 0;
  const scroll = Math.min(maxScroll, Math.max(0, wanted));
  return {
    tops: Array.from({ length: count }, (_, i) => contentTop(i) - scroll),
    moreAbove: scroll > 0.5,
    moreBelow: scroll < maxScroll - 0.5,
  };
}
