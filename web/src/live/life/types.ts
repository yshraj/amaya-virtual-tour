/*
 * LifeLayer hook (M1 defines the interface and a no-op default). The life shader prototype (agent M1-B, docs/amaya-p8/prototypes/life)
 * plugs in here later. Effects run only at rest and fade out on move start.
 */
import type { LookId } from "../selection/state";

export interface LifeContext {
  look: LookId;
  /** True when the camera is at rest on the hero view. */
  rest: boolean;
  /** Milliseconds since rest began (0 when not at rest); effects start after rest.delay. */
  restMs: number;
  /** Time in seconds for periodic processes. */
  timeS: number;
  /** Home-mask label texture from the registered proxy, or null when not available. */
  homeMask: WebGLTexture | null;
  viewport: { w: number; h: number };
}

export interface LifeOutput {
  /** 0 to 1: how much of the layer is visible this frame. */
  fade: number;
  uniforms: Record<string, number | number[]>;
  /** Optional GLSL chunk for the composite pass (not used by the no-op). */
  fragmentChunk?: string;
}

export interface LifePass {
  readonly id: string;
  /** Called once with the GL context when the engine starts. Optional. */
  setup?(gl: WebGL2RenderingContext): void;
  frame(ctx: LifeContext): LifeOutput;
}

export const NO_LIFE: LifeOutput = { fade: 0, uniforms: {} };

export class NoopLifePass implements LifePass {
  readonly id = "noop";
  frame(_ctx: LifeContext): LifeOutput {
    return NO_LIFE;
  }
}
