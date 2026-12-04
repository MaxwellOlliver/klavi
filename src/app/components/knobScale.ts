/** Maps a numeric range onto a knob's 0…1 travel, linearly or (for Hz, ms, rates) logarithmically. */
export function knobScale(range: { min: number; max: number; scale?: 'log' }) {
  const { min, max } = range;
  if (range.scale === 'log') {
    const ratio = Math.log(max / min);
    return {
      toPosition: (v: number) => Math.log(Math.min(max, Math.max(min, v)) / min) / ratio,
      fromPosition: (p: number) => min * Math.exp(p * ratio),
    };
  }
  return {
    toPosition: (v: number) => (Math.min(max, Math.max(min, v)) - min) / (max - min),
    fromPosition: (p: number) => min + p * (max - min),
  };
}
