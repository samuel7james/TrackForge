import { test } from "node:test";
import assert from "node:assert/strict";
import { trackDocumentSchema, createEmptyTrackDocument } from "../../src/modules/track-format/schema";

// A minimal valid document to mutate per-case.
function validDoc() {
  const doc = createEmptyTrackDocument("Test Track");
  doc.track.cells = [
    [0, 0, "track-finish", 0],
    [0, 1, "track-straight", 0],
  ];
  return doc;
}

test("accepts a normal document", () => {
  const r = trackDocumentSchema.safeParse(validDoc());
  assert.equal(r.success, true);
});

test("F3: rejects out-of-range cell coordinates", () => {
  const doc = validDoc();
  // The client-side renderer (buildTrack / computeTrackBounds) iterates the
  // full minX..maxX x minZ..maxZ grid, so an extreme coordinate makes every
  // visitor's browser hang. Such a document must never be storable.
  doc.track.cells = [
    [0, 0, "track-finish", 0],
    [9_000_000_000_000_000, 9_000_000_000_000_000, "track-straight", 0],
  ] as typeof doc.track.cells;
  assert.equal(trackDocumentSchema.safeParse(doc).success, false);
});

test("F3: rejects coordinates just past the bound but accepts the edge", () => {
  const doc = validDoc();
  doc.track.cells = [
    [1000, -1000, "track-finish", 0],
    [1001, 0, "track-straight", 0],
  ] as typeof doc.track.cells;
  assert.equal(trackDocumentSchema.safeParse(doc).success, false);

  const ok = validDoc();
  ok.track.cells = [
    [1000, -1000, "track-finish", 0],
    [-1000, 1000, "track-straight", 0],
  ] as typeof ok.track.cells;
  assert.equal(trackDocumentSchema.safeParse(ok).success, true);
});

test("F3: rejects non-integer / non-finite coordinates", () => {
  for (const bad of [1.5, Infinity, NaN]) {
    const doc = validDoc();
    doc.track.cells = [
      [0, 0, "track-finish", 0],
      [bad, 0, "track-straight", 0],
    ] as typeof doc.track.cells;
    assert.equal(trackDocumentSchema.safeParse(doc).success, false, `coord ${bad} should be rejected`);
  }
});

test("F4: rejects an oversized createdAt/updatedAt string", () => {
  const doc = validDoc();
  doc.meta.createdAt = "A".repeat(4_000_000);
  assert.equal(trackDocumentSchema.safeParse(doc).success, false);

  const doc2 = validDoc();
  doc2.meta.updatedAt = "B".repeat(500);
  assert.equal(trackDocumentSchema.safeParse(doc2).success, false);
});

test("F4: still accepts a real ISO timestamp", () => {
  const doc = validDoc();
  const now = new Date().toISOString();
  doc.meta.createdAt = now;
  doc.meta.updatedAt = now;
  assert.equal(trackDocumentSchema.safeParse(doc).success, true);
});
