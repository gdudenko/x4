import { describe, expect, it } from 'vitest';
import type { Cluster, Sector } from '../shared/services/model/model';
import { CLUSTER_RADIUS, GalaxyLayout, SectorShape } from './galaxy-layout';

// Same constants as X4 Builder's Paint_Galaxy (map units are 1,000 km).
const CLUSTER_HEX_WIDTH = ((5564 / 100) * (340000 / 1_000_000)) / 1.1;
const CLUSTER_HEX_HEIGHT = ((4818 / 100) * (340000 / 1_000_000)) / 1.1;
const SECTOR_HEX_WIDTH = CLUSTER_HEX_WIDTH / 2.1;
const SECTOR_HEX_HEIGHT = CLUSTER_HEX_HEIGHT / 2.1;
const CLUSTER_HEX_RADIUS = CLUSTER_HEX_WIDTH / 2;
const SECTOR_HEX_RADIUS = SECTOR_HEX_WIDTH / 2;
const STEP_X = (CLUSTER_HEX_WIDTH - SECTOR_HEX_WIDTH) / 2;
const STEP_Y = (CLUSTER_HEX_HEIGHT - SECTOR_HEX_HEIGHT) / 2;

function sector(id: string, x: number, z: number): Sector {
	return { id, x, z, gates: [], highways: [] } as unknown as Sector;
}

function cluster(id: string, x: number, z: number, sectors: string[]): Cluster {
	return { id, x, z, sectors } as Cluster;
}

/** The shapes of one cluster in map units relative to the cluster centre. */
function place(cx: number, cz: number, sectors: Sector[]): Map<string, SectorShape> {
	const byId = new Map(sectors.map((s) => [s.id, s]));
	const layout = GalaxyLayout.of([cluster('cluster', cx, cz, sectors.map((s) => s.id))], (id) => byId.get(id));
	return new Map(
		layout.shapes.map((shape) => [
			shape.sector.id,
			{ ...shape, x: shape.x - cx / 1000, y: shape.y + cz / 1000 },
		])
	);
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

describe('GalaxyLayout', () => {
	it('places a single sector at the cluster centre with the X4 Builder cluster hex size', () => {
		const layout = GalaxyLayout.of(
			[cluster('cluster_02', 15000, 25980, ['cluster_02_sector001'])],
			() => sector('cluster_02_sector001', 0, 0)
		);
		const shape = layout.shapes[0];
		expect(shape.x).toBeCloseTo(15, 6);
		expect(shape.y).toBeCloseTo(-25.98, 6);
		expect(shape.r).toBeCloseTo(CLUSTER_HEX_RADIUS, 6);
	});

	it('keeps the galaxy grid spacing between clusters', () => {
		const layout = GalaxyLayout.of(
			[
				cluster('a', 0, 0, ['a_s1']),
				cluster('b', CLUSTER_RADIUS * 1000 * 1.5, (CLUSTER_RADIUS * 1000 * Math.sqrt(3)) / 2, ['b_s1']),
			],
			(id) => sector(id, 0, 0)
		);
		const [a, b] = layout.shapes;
		expect(distance(a, b)).toBeCloseTo(Math.sqrt(3) * CLUSTER_RADIUS, 6);
	});

	it('places two sectors with the X4 Builder offsets and signs', () => {
		const placed = place(0, 0, [sector('s1', 0, 0), sector('s2', 10, 10)]);
		const s1 = placed.get('s1')!;
		const s2 = placed.get('s2')!;
		// s2.x > 0: s2 goes right, s1 left; s2.z >= 0: s1 goes down and s2 up
		expect(s2.x).toBeCloseTo(0.475 * STEP_X, 6);
		expect(s2.y).toBeCloseTo(-0.95 * STEP_Y, 6);
		expect(s1.x).toBeCloseTo(-0.475 * STEP_X, 6);
		expect(s1.y).toBeCloseTo(0.95 * STEP_Y, 6);
		expect(s1.r).toBeCloseTo(SECTOR_HEX_RADIUS, 6);
		expect(s2.r).toBeCloseTo(SECTOR_HEX_RADIUS, 6);
	});

	it('uses the hardcoded two-sector overrides for cluster_42 and cluster_104', () => {
		const c42 = place(0, 0, [sector('cluster_42_sector001', 0, 0), sector('cluster_42_sector002', 112673, 0)]);
		expect(c42.get('cluster_42_sector001')!.x).toBeCloseTo(-0.475 * STEP_X, 6);
		expect(c42.get('cluster_42_sector001')!.y).toBeCloseTo(-0.95 * STEP_Y, 6);
		expect(c42.get('cluster_42_sector002')!.x).toBeCloseTo(0.475 * STEP_X, 6);
		expect(c42.get('cluster_42_sector002')!.y).toBeCloseTo(0.95 * STEP_Y, 6);

		const c104 = place(0, 0, [
			sector('cluster_104_sector001', 0, 0),
			sector('cluster_104_sector002', 0, -175890),
		]);
		expect(c104.get('cluster_104_sector001')!.x).toBeCloseTo(-0.475 * STEP_X, 6);
		expect(c104.get('cluster_104_sector001')!.y).toBeCloseTo(-0.95 * STEP_Y, 6);
		expect(c104.get('cluster_104_sector002')!.x).toBeCloseTo(0.475 * STEP_X, 6);
		expect(c104.get('cluster_104_sector002')!.y).toBeCloseTo(0.95 * STEP_Y, 6);
	});

	it('places a zero-offset second sector like X4 Builder (first right/up, second left/down)', () => {
		const placed = place(0, 0, [sector('cluster_25_sector001', 0, 0), sector('cluster_25_sector002', 0, -37855)]);
		expect(placed.get('cluster_25_sector001')!.x).toBeCloseTo(0.475 * STEP_X, 6);
		expect(placed.get('cluster_25_sector001')!.y).toBeCloseTo(-0.95 * STEP_Y, 6);
		expect(placed.get('cluster_25_sector002')!.x).toBeCloseTo(-0.475 * STEP_X, 6);
		expect(placed.get('cluster_25_sector002')!.y).toBeCloseTo(0.95 * STEP_Y, 6);
	});

	it('places three sectors in XML order at the X4 Builder triangle positions', () => {
		const ids = ['cluster_01_sector001', 'cluster_01_sector002', 'cluster_01_sector003'];
		const placed = place(0, 0, [sector(ids[0], 0, 0), sector(ids[1], -21114, 7382), sector(ids[2], 38620, 53635)]);
		expect(placed.get(ids[0])!.x).toBeCloseTo(0.475 * STEP_X, 6);
		expect(placed.get(ids[0])!.y).toBeCloseTo(0.95 * STEP_Y, 6);
		expect(placed.get(ids[1])!.x).toBeCloseTo(-0.95 * STEP_X, 6);
		expect(placed.get(ids[1])!.y).toBeCloseTo(0, 6);
		expect(placed.get(ids[2])!.x).toBeCloseTo(0.475 * STEP_X, 6);
		expect(placed.get(ids[2])!.y).toBeCloseTo(-0.95 * STEP_Y, 6);
		for (const shape of placed.values()) {
			expect(shape.r).toBeCloseTo(SECTOR_HEX_RADIUS, 6);
		}
		expect(Math.hypot(placed.get(ids[0])!.x, placed.get(ids[0])!.y)).toBeCloseTo(
			Math.hypot(0.475 * STEP_X, 0.95 * STEP_Y),
			6
		);
		expect(Math.hypot(placed.get(ids[1])!.x, placed.get(ids[1])!.y)).toBeCloseTo(0.95 * STEP_X, 6);
		expect(Math.hypot(placed.get(ids[2])!.x, placed.get(ids[2])!.y)).toBeCloseTo(
			Math.hypot(0.475 * STEP_X, 0.95 * STEP_Y),
			6
		);
	});

	it('uses the hardcoded three-sector orientations for cluster_108 and cluster_606', () => {
		const c108 = place(0, 0, [
			sector('cluster_108_sector001', 0, 0),
			sector('cluster_108_sector002', -55074, -159401),
			sector('cluster_108_sector003', -32631, 134273),
		]);
		expect(c108.get('cluster_108_sector001')!.x).toBeCloseTo(0.95 * STEP_X, 6);
		expect(c108.get('cluster_108_sector001')!.y).toBeCloseTo(0, 6);
		expect(c108.get('cluster_108_sector002')!.x).toBeCloseTo(-0.475 * STEP_X, 6);
		expect(c108.get('cluster_108_sector002')!.y).toBeCloseTo(0.95 * STEP_Y, 6);
		expect(c108.get('cluster_108_sector003')!.x).toBeCloseTo(-0.475 * STEP_X, 6);
		expect(c108.get('cluster_108_sector003')!.y).toBeCloseTo(-0.95 * STEP_Y, 6);

		const c606 = place(0, 0, [
			sector('cluster_606_sector001', 0, 0),
			sector('cluster_606_sector002', -622, -41743),
			sector('cluster_606_sector003', 59112, -2041),
		]);
		expect(c606.get('cluster_606_sector001')!.x).toBeCloseTo(-0.475 * STEP_X, 6);
		expect(c606.get('cluster_606_sector001')!.y).toBeCloseTo(-0.95 * STEP_Y, 6);
		expect(c606.get('cluster_606_sector002')!.x).toBeCloseTo(-0.475 * STEP_X, 6);
		expect(c606.get('cluster_606_sector002')!.y).toBeCloseTo(0.95 * STEP_Y, 6);
		expect(c606.get('cluster_606_sector003')!.x).toBeCloseTo(0.95 * STEP_X, 6);
		expect(c606.get('cluster_606_sector003')!.y).toBeCloseTo(0, 6);
	});

	it('keeps more than three sectors visible at the centre', () => {
		const sectors = Array.from({ length: 4 }, (_, i) => sector(`s${i}`, i * 10, 0));
		const placed = place(15000, 8660, sectors);
		expect(placed.size).toBe(4);
		for (const shape of placed.values()) {
			expect(shape.x).toBeCloseTo(0, 6);
			expect(shape.y).toBeCloseTo(0, 6);
			expect(shape.r).toBeCloseTo(SECTOR_HEX_RADIUS, 6);
		}
	});

	it('maps sector positions to the map with x to the right and z up', () => {
		const shape = { x: 100, y: 50, r: 10 } as SectorShape;
		const position = GalaxyLayout.markerPosition(shape, 250, 250);
		expect(position.x).toBeGreaterThan(shape.x);
		expect(position.y).toBeLessThan(shape.y);

		// 500 km reach the hex radius, and the marker stays on that edge beyond it
		const edge = GalaxyLayout.markerPosition(shape, 500, 0);
		expect(distance(edge, shape)).toBeCloseTo(shape.r, 6);
		const half = GalaxyLayout.markerPosition(shape, 250, 0);
		expect(distance(half, shape)).toBeCloseTo(shape.r / 2, 6);
		const far = GalaxyLayout.markerPosition(shape, 1500, 0);
		expect(distance(far, shape)).toBeCloseTo(shape.r, 6);
	});
});
