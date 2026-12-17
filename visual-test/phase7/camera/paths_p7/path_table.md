# P7-A2 camera path table (dry run, nothing rendered)

Limits: yaw step <= 3 deg/frame; centroid offset = angle between the heading and the direction to the tower centroid (0 = centred);
clearance = horizontal distance from the camera to each tower footprint (+2 m), below 121 m. Set L: spec value after --fill-L.

| key | clip | frames | seconds | L (deg) | max yaw step (deg/frame) | at frame | centroid offset (deg) | min clearance (m) per tower | clear |
|---|---|---|---|---|---|---|---|---|---|
| L:top-spoke:OL1 | L_OL1_TOP_p7 | 72 | 3.000 | 372.71 | 2.721 | 24 | 1.45 | A 337.23, B 285.61, C 236.03 | yes |
| L:top-spoke:OL2 | L_OL2_TOP_p7 | 72 | 3.000 | 368.12 | 1.946 | 24 | 0.00 | A 199.79, B 206.27, C 225.98 | yes |
| L:top-spoke:OL3 | L_OL3_TOP_p7 | 72 | 3.000 | 331.37 | 1.557 | 1 | 1.45 | A 233.8, B 286.56, C 340.39 | yes |
| L:turn-retime:0 | L0_p7 | 62 | 2.583 | 70.00 | 1.745 | 16 | 2.05 | A 187.09, B 183.5, C 184.87 | yes |
