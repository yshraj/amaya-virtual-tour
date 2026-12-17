/**
 * The official AMAYA wordmark: the outlined vector from the brand's own AMAYA.svg (public/brand/AMAYA.svg, viewBox 528.2 x 73.6),
 * drawn as an inline SVG so it takes `currentColor`. It is an image, never retyped text: the brand has no font for it.
 */
export function Wordmark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg className={className} viewBox="0 0 528.2 73.6" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false" preserveAspectRatio="xMidYMid meet">
      <path fill="currentColor" d="M45,.6l31.6,72.3h-13L38.4,12.9l-25.1,60H.6L32.5.6h12.5ZM154.6,49.7L129.6.6h-14.2v72.3h11.2V17.7l24,47.7h7.7l23.8-47.7v55.2h11.4V.6h-14.1l-24.8,49h0ZM495.9.6h-12.5l-31.9,72.3h12.7l25.1-60,25.2,60h13L495.9.6ZM380,36.4L359.4.6h-12.3l27,48v24.3h12.1v-24.7L412.6.6h-12.4l-20.2,35.7ZM264.2.6l-31.9,72.3h12.7l25.1-60,25.2,60h13L276.7.6h-12.5Z" />
    </svg>
  );
}
