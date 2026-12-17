/**
 * Camera sidecar exported from Blender next to each pre-rendered still.
 *
 * Mirrors the format written by spike/blender/build_spike.py (see spike/web/public/data/camera.json)
 * and consumed by spike/web/src/registeredCamera.js. Field names are kept identical so spike output
 * loads unchanged.
 *
 * Coordinate space: glTF / three.js (Y up, metres). The exporter converts Blender's Z-up world with
 * p_gl = Rx(-90deg) * p_blender, then decomposes the camera's matrix_world into position + quaternion.
 */

/** Blender `Camera.sensor_fit`. Only HORIZONTAL (or AUTO with a landscape image) is supported by the maths. */
export type SensorFit = "AUTO" | "HORIZONTAL" | "VERTICAL";

export interface CameraSidecar {
  /** Paths (relative to the site root / public/) of the images rendered from this camera. */
  image?: {
    /** Beauty render shown to the user. */
    hero?: string;
    /** Optional exact ID pass (flat colours per object) used for registration tests. */
    id?: string;
    [pass: string]: string | undefined;
  };
  /** Render resolution in pixels: [resolution_x, resolution_y] at 100%. */
  size: [width: number, height: number];
  /** Camera world position, three.js space (from matrix_world). */
  position: [x: number, y: number, z: number];
  /** Camera world rotation as a quaternion [x, y, z, w], three.js space (from matrix_world). */
  quaternion: [x: number, y: number, z: number, w: number];
  /** Blender `Camera.lens`: focal length in millimetres. */
  lensMm: number;
  /** Blender `Camera.sensor_width` in millimetres. */
  sensorWidthMm: number;
  /** Blender `Camera.sensor_height` in millimetres (only used with VERTICAL fit; informational today). */
  sensorHeightMm: number;
  /** Blender `Camera.sensor_fit`. */
  sensorFit: SensorFit;
  /** Blender `Camera.shift_x`, in units of the image width (for HORIZONTAL fit). */
  shiftX: number;
  /** Blender `Camera.shift_y`, in units of the image width (for HORIZONTAL fit). */
  shiftY: number;
  /** Blender `Camera.clip_start` (near plane), metres. */
  clipStart: number;
  /** Blender `Camera.clip_end` (far plane), metres. */
  clipEnd: number;
  /**
   * Free-form build parameters the exporter recorded (the spike writes massing assumptions here).
   * Not used by the rendering maths.
   */
  params?: Record<string, number | string | boolean>;
}

/** How a render is fitted to the viewport (matches CSS object-fit). */
export type ImageFit = "cover" | "contain";
