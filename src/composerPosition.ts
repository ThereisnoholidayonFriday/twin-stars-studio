type Rect = { x: number; y: number; width: number; height: number };
export function composerPosition(
  stage: { width: number; height: number },
  panel: { width: number; height: number },
  anchor?: Rect,
) {
  const margin = 14;
  const clamp = (value: number, max: number) =>
    Math.max(margin, Math.min(value, max - margin));
  const x = anchor
    ? anchor.x + anchor.width / 2 - panel.width / 2
    : (stage.width - panel.width) / 2;
  let y = stage.height - panel.height - 64;
  if (anchor) {
    y = anchor.y + anchor.height + 14;
    if (
      y + panel.height > stage.height - margin &&
      anchor.y - panel.height - 14 >= margin
    )
      y = anchor.y - panel.height - 14;
  }
  return {
    left: clamp(x, stage.width - panel.width),
    top: clamp(y, stage.height - panel.height),
  };
}
