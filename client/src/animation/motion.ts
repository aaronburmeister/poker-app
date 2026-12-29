/** Whether to animate: not in a background tab, or when the device asks for reduced motion */
export function motionAllowed(): boolean {
  return !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
