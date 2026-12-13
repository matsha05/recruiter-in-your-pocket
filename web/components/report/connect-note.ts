/** The line runs from the cited words on the sheet to the note pin.
 * Read the rendered positions so a second line of type or a late font
 * changes the path along with the words. The SVG carries no content. */
export function drawNote(root: HTMLElement, paper: Element, words: Element) {
  const frame = root.getBoundingClientRect();
  const fragments = words.getClientRects();
  const pin = root.querySelector("[data-pin]")!.getBoundingClientRect();
  const sheet = paper.getBoundingClientRect();
  const compact = pin.top >= sheet.bottom;
  const mark = fragments[compact ? fragments.length - 1 : 0] ?? words.getBoundingClientRect();
  const endX = pin.left + pin.width / 2 - frame.left;
  const endY = pin.top + pin.height / 2 - frame.top;
  const x = compact ? endX : sheet.right - frame.left - 14;
  const y = mark.top + mark.height / 2 - frame.top;
  const mid = (x + endX) / 2;
  const dot = root.querySelector("[data-connector] circle")!;
  dot.setAttribute("cx", String(x));
  dot.setAttribute("cy", String(y));
  root.querySelector("[data-connector] path")!.setAttribute("d", compact
    ? `M${x} ${y}V${endY}`
    : `M${x} ${y}C${mid} ${y} ${mid} ${endY} ${endX} ${endY}`);
}
