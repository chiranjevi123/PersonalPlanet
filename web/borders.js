// Minimal ESRI shapefile polygon reader for the bundled Natural Earth data.
//
// This mirrors `geography.load_country_boundaries()` in the Python project:
// only Polygon/PolygonZ/PolygonM records are handled, shapefile X/Y are
// longitude/latitude, and each returned ring is an array of [latitude, longitude].

export function parseCountryBoundaries(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 100 || view.getInt32(0, false) !== 9994) {
    throw new Error("Not a valid ESRI shapefile");
  }

  const rings = [];
  let offset = 100;
  while (offset + 8 <= buffer.byteLength) {
    const contentWords = view.getInt32(offset + 4, false);
    offset += 8;
    const size = contentWords * 2;
    const recordStart = offset;
    const recordEnd = Math.min(buffer.byteLength, offset + size);
    offset += size;
    if (recordEnd - recordStart < 44) continue;

    const shapeType = view.getInt32(recordStart, true);
    if (![5, 15, 25].includes(shapeType)) continue;

    const partCount = view.getInt32(recordStart + 36, true);
    const pointCount = view.getInt32(recordStart + 40, true);
    const partsOffset = recordStart + 44;
    const pointsOffset = partsOffset + partCount * 4;
    if (partCount <= 0 || pointCount <= 0) continue;
    if (pointsOffset + pointCount * 16 > recordEnd) continue;

    const starts = [];
    for (let i = 0; i < partCount; i += 1) {
      starts.push(view.getInt32(partsOffset + i * 4, true));
    }

    const coords = [];
    for (let i = 0; i < pointCount; i += 1) {
      const pointOffset = pointsOffset + i * 16;
      coords.push([
        view.getFloat64(pointOffset, true),
        view.getFloat64(pointOffset + 8, true),
      ]);
    }

    for (let partIndex = 0; partIndex < starts.length; partIndex += 1) {
      const begin = starts[partIndex];
      const end = partIndex + 1 < starts.length ? starts[partIndex + 1] : pointCount;
      if (end - begin < 2) continue;
      const ring = [];
      for (let i = begin; i < end; i += 1) {
        // Shapefile stores X=longitude, Y=latitude.
        ring.push([coords[i][1], coords[i][0]]);
      }
      rings.push(ring);
    }
  }
  return rings;
}

export async function loadCountryBoundaries(url = "../assets/ne_110m_admin_0_countries.shp") {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load country boundaries (${response.status})`);
  return parseCountryBoundaries(await response.arrayBuffer());
}
