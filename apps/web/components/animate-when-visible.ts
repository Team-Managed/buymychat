// Runs draw() every frame only while the canvas is on screen, so off-screen canvases cost nothing.
export function animateWhenVisible(canvas: HTMLCanvasElement, draw: (now: number) => void) {
  let frame = 0;
  const loop = (now: number) => {
    draw(now);
    frame = requestAnimationFrame(loop);
  };
  const observer = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (entry?.isIntersecting) frame = requestAnimationFrame(loop);
  });
  observer.observe(canvas);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}
