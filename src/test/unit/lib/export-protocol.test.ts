import { expect, it } from "vitest";
import { exportMonitorSize } from "#lib/export-protocol.ts";

it.each([
  [1920, 1080, 480, 270],
  [1920, 800, 480, 200],
  [1080, 1920, 152, 270],
  [128, 96, 128, 96],
  [10_000, 2, 480, 1],
])("fits a %s × %s export monitor within its bounds", (width, height, expectedWidth, expectedHeight) => {
  expect(exportMonitorSize(width, height)).toEqual({ width: expectedWidth, height: expectedHeight });
});
