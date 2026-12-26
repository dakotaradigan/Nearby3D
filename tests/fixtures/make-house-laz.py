"""Makes house.laz, a small file of made-up laser points for the tests (see house.mjs). No real place is in it.

    pip install "laspy[lazrs]" numpy
    python tests/fixtures/make-house-laz.py tests/fixtures/house.laz

The ground is flat, 100 m above the sea. On it stands a house of 14 m by 8 m with a pointed roof: its walls are 5 m high,
and its ridge, along the long side, is 8 m high. A tree stands at its corner. One point is marked as not to be used.
The positions are Web Mercator numbers, as most public surveys have them, so 1 m on the ground is 1 / cos(latitude) of them.
"""
import math
import sys

import laspy
import numpy as np

MX, MY = -13000000.0, 6000000.0  # the middle of the house
HALF = 20037508.342789244
K = math.cosh(MY * math.pi / HALF)  # Web Mercator numbers for one metre on the ground, at this latitude

rng = np.random.default_rng(7)
rows = []  # east and north of the middle in metres, height, class, echo, echoes, not to be used
step = 0.64 / K
for x in np.arange(-32 / K + step / 2, 32 / K, step):
    for y in np.arange(-32 / K + step / 2, 32 / K, step):
        px, py = x + rng.uniform(-0.1, 0.1), y + rng.uniform(-0.1, 0.1)
        house = abs(px) <= 7 and abs(py) <= 4
        rows.append((px, py, 100 + (5 + 3 * (1 - abs(py) / 4) if house else 0) + rng.normal(0, 0.03), 6 if house else 2, 1, 1, 0))
for k in range(60):
    angle, off = rng.uniform(0, 2 * math.pi), rng.uniform(0, 2.2)
    rows.append((11 + off * math.cos(angle), 9 + off * math.sin(angle), 100 + rng.uniform(3, 9), 5, 1 + k % 3, 3, 0))
rows.append((0, 0, 500, 1, 1, 1, 1))
x, y, z, kind, echo, echoes, held = map(np.array, zip(*rows))

header = laspy.LasHeader(point_format=6, version="1.4")
header.scales = np.array([0.01, 0.01, 0.01])
header.offsets = np.array([MX, MY, 0.0])
las = laspy.LasData(header)
las.x, las.y, las.z = MX + x * K, MY + y * K, z
las.classification = kind.astype(np.uint8)
las.return_number = echo.astype(np.uint8)
las.number_of_returns = echoes.astype(np.uint8)
las.withheld = held.astype(np.uint8)
las.write(sys.argv[1])
print(len(rows), "points")
