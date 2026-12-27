import { Cluster, Sector } from '../shared/services/model/model';

/** Map units are thousands of km; the game places systems on a flat-top hex grid of radius 10,000 km. */
export const CLUSTER_RADIUS = 10;

/**
 * Geometry of the galaxy map as drawn by X4 Builder (Paint_Galaxy): its map_object SVG is 5564 x 4818
 * and is scaled by 340000 / 100 per unit (in 1,000 km map units), with 1.1 and 2.1 margins for the
 * cluster and sector hexes.
 */
const MAP_OBJECT_WIDTH = 5564;
const MAP_OBJECT_HEIGHT = 4818;
const MAP_OBJECT_SCALE = 340000 / 1_000_000;
const CLUSTER_HEX_WIDTH = ((MAP_OBJECT_WIDTH / 100) * MAP_OBJECT_SCALE) / 1.1;
const CLUSTER_HEX_HEIGHT = ((MAP_OBJECT_HEIGHT / 100) * MAP_OBJECT_SCALE) / 1.1;
const SECTOR_HEX_WIDTH = CLUSTER_HEX_WIDTH / 2.1;
const SECTOR_HEX_HEIGHT = CLUSTER_HEX_HEIGHT / 2.1;
const CLUSTER_HEX_RADIUS = CLUSTER_HEX_WIDTH / 2;
const SECTOR_HEX_RADIUS = SECTOR_HEX_WIDTH / 2;
const SECTOR_STEP_X = (CLUSTER_HEX_WIDTH - SECTOR_HEX_WIDTH) / 2;
const SECTOR_STEP_Y = (CLUSTER_HEX_HEIGHT - SECTOR_HEX_HEIGHT) / 2;

export interface Point {
	x: number;
	y: number;
}

export interface SectorShape extends Point {
	sector: Sector;
	cluster: Cluster;
	/** Hex radius. */
	r: number;
	points: string;
}

export interface MapLink {
	from: SectorShape;
	to: SectorShape;
	type: 'gate' | 'accelerator' | 'highway';
	x1: number;
	y1: number;
	x2: number;
	y2: number;
}

export class GalaxyLayout {
	private constructor(
		readonly shapes: SectorShape[],
		readonly links: MapLink[],
		readonly bounds: { x: number; y: number; w: number; h: number }
	) {}

	/** Map position of a point inside a sector (km); game positions are within roughly ±500 km of the center. */
	static markerPosition(shape: SectorShape, x: number, z: number): Point {
		// 500 km of sector space map to the hex radius, so objects use the whole hex instead of its middle 70%.
		const scale = shape.r / 500;
		const clamp = (v: number) => Math.max(-shape.r, Math.min(shape.r, v));
		return { x: shape.x + clamp(x * scale), y: shape.y + clamp(-z * scale) };
	}

	static hexPoints(x: number, y: number, r: number): string {
		const result: string[] = [];
		for (let i = 0; i < 6; i++) {
			const angle = (Math.PI / 3) * i;
			result.push(`${(x + r * Math.cos(angle)).toFixed(2)},${(y + r * Math.sin(angle)).toFixed(2)}`);
		}
		return result.join(' ');
	}

	/**
	 * Places the sectors of a cluster the way X4 Builder paints the galaxy map: one sector fills the
	 * cluster cell, two/three sectors sit at the fixed fractional positions around the cluster centre
	 * (with the few clusters whose layout is hardcoded there), and extra sectors are kept at the centre.
	 */
	private static placeSectors(cluster: Cluster, sectors: Sector[]): SectorShape[] {
		const cx = cluster.x / 1000;
		const cy = -cluster.z / 1000;

		if (sectors.length === 1) {
			return [
				{
					sector: sectors[0],
					cluster,
					x: cx,
					y: cy,
					r: CLUSTER_HEX_RADIUS,
					points: GalaxyLayout.hexPoints(cx, cy, CLUSTER_HEX_RADIUS),
				},
			];
		}
		if (sectors.length > 3) {
			// The game layout has at most three sectors per cluster; keep any extra sectors visible at the centre.
			return sectors.map((sector) => ({
				sector,
				cluster,
				x: cx,
				y: cy,
				r: SECTOR_HEX_RADIUS,
				points: GalaxyLayout.hexPoints(cx, cy, SECTOR_HEX_RADIUS),
			}));
		}

		const offsets = new Map<string, Point>();

		if (sectors.length === 2) {
			const [first, second] = sectors;
			let fxFrac = 0.475;
			let fyFrac = -0.95;
			const sxFrac = second.x > 0 ? 0.475 : -0.475;
			if (second.x > 0) {
				fxFrac = -0.475;
			}
			let syFrac: number;
			if (second.z < 0) {
				syFrac = 0.95;
			} else {
				fyFrac = 0.95;
				syFrac = -0.95;
			}
			if (second.id === 'cluster_42_sector002') {
				fyFrac = -0.95;
				syFrac = 0.95;
			}
			if (first.id === 'cluster_104_sector001') {
				fxFrac = -0.475;
				// X4 Builder flips both sectors for this cluster regardless of the stored offsets.
				offsets.set(second.id, { x: 0.475 * SECTOR_STEP_X, y: syFrac * SECTOR_STEP_Y });
			} else {
				offsets.set(second.id, { x: sxFrac * SECTOR_STEP_X, y: syFrac * SECTOR_STEP_Y });
			}
			offsets.set(first.id, { x: fxFrac * SECTOR_STEP_X, y: fyFrac * SECTOR_STEP_Y });
		} else {
			const defaults: Point[] = [
				{ x: 0.475 * SECTOR_STEP_X, y: 0.95 * SECTOR_STEP_Y },
				{ x: -0.95 * SECTOR_STEP_X, y: 0 },
				{ x: 0.475 * SECTOR_STEP_X, y: -0.95 * SECTOR_STEP_Y },
			];
			const special: Record<string, Point> = {
				cluster_108_sector001: { x: 0.95 * SECTOR_STEP_X, y: 0 },
				cluster_108_sector002: { x: -0.475 * SECTOR_STEP_X, y: 0.95 * SECTOR_STEP_Y },
				cluster_108_sector003: { x: -0.475 * SECTOR_STEP_X, y: -0.95 * SECTOR_STEP_Y },
				cluster_606_sector001: { x: -0.475 * SECTOR_STEP_X, y: -0.95 * SECTOR_STEP_Y },
				cluster_606_sector002: { x: -0.475 * SECTOR_STEP_X, y: 0.95 * SECTOR_STEP_Y },
				cluster_606_sector003: { x: 0.95 * SECTOR_STEP_X, y: 0 },
			};
			sectors.forEach((sector, i) => offsets.set(sector.id, special[sector.id] ?? defaults[i]));
		}

		return sectors.map((sector) => {
			const point = offsets.get(sector.id)!;
			const x = cx + point.x;
			const y = cy + point.y;
			return {
				sector,
				cluster,
				x,
				y,
				r: SECTOR_HEX_RADIUS,
				points: GalaxyLayout.hexPoints(x, y, SECTOR_HEX_RADIUS),
			};
		});
	}

	/** Line between two hexes, trimmed so that it starts and ends near their borders. */
	private static link(from: SectorShape, to: SectorShape, type: MapLink['type']): MapLink {
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const length = Math.hypot(dx, dy) || 1;
		const trim = type === 'highway' ? 0.45 : 0.7;
		return {
			from,
			to,
			type,
			x1: from.x + (dx / length) * from.r * trim,
			y1: from.y + (dy / length) * from.r * trim,
			x2: to.x - (dx / length) * to.r * trim,
			y2: to.y - (dy / length) * to.r * trim,
		};
	}

	static of(clusters: Cluster[], getSector: (id: string) => Sector | undefined): GalaxyLayout {
		const shapes = clusters.flatMap((c) =>
			GalaxyLayout.placeSectors(
				c,
				c.sectors.map(getSector).filter((s): s is Sector => !!s)
			)
		);
		const byId = new Map(shapes.map((s) => [s.sector.id, s]));

		const links: MapLink[] = [];
		for (const shape of shapes) {
			for (const gate of shape.sector.gates) {
				const other = byId.get(gate.sector);
				if (other && shape.sector.id < other.sector.id) {
					links.push(GalaxyLayout.link(shape, other, gate.type));
				}
			}
			for (const id of shape.sector.highways) {
				const other = byId.get(id);
				if (other && shape.sector.id < other.sector.id) {
					links.push(GalaxyLayout.link(shape, other, 'highway'));
				}
			}
		}

		const xs = shapes.map((s) => s.x);
		const ys = shapes.map((s) => s.y);
		const margin = CLUSTER_RADIUS * 1.5;
		const x = Math.min(...xs) - margin;
		const y = Math.min(...ys) - margin;
		const w = Math.max(...xs) + margin - x;
		const h = Math.max(...ys) + margin - y;
		return new GalaxyLayout(shapes, links, { x, y, w, h });
	}
}
