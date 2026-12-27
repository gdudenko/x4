import { MacroId } from '../../core/macro-id';
import { ElementStack } from '../../core/xml/element-stack';
import { XmlExtractor } from '../../core/xml/xml-extractor';
import { XmlAttributes } from '../../core/xml/xml-stream-scanner';
import {
	SaveBuildOrder,
	SaveMap,
	SaveSector,
	SaveStation,
	SaveBuildState,
	ShipCounts,
} from '../map/save-map-model';
import { StationDetails } from './station-details';
import { SavePosition } from './save-position';

const SHIP_CLASSES: Record<string, number> = { ship_xs: 0, ship_s: 1, ship_m: 2, ship_l: 3, ship_xl: 4 };

interface ZoneNode {
	kind: 'zone';
	macro: string;
	isDefault: boolean;
	x: number;
	z: number;
}
interface SectorNode {
	kind: 'sector';
	sector: SaveSector;
}
interface StationNode {
	kind: 'station';
	station: SaveStation;
	zone?: ZoneNode;
	x: number;
	z: number;
	details: StationDetails;
	builds: PendingBuild[];
}
interface ShipNode {
	kind: 'ship';
}
type MapNode = ZoneNode | SectorNode | StationNode | ShipNode;

/** A build order while the save streams: a ship build points at the ship component it spawns. */
interface PendingBuild {
	type: string;
	state: SaveBuildState;
	component?: string;
	modules?: string[];
}

/** Equipment components installed on a ship component. */
interface ShipEquipment {
	id: string;
	macro?: string;
	equipment: string[];
}

interface ComponentScope {
	depth: number;
	ship?: ShipEquipment;
}

/** Component classes that are installed equipment of the ship that contains them. */
const EQUIPMENT_CLASSES = new Set([
	'engine',
	'shieldgenerator',
	'weapon',
	'turret',
	'missilelauncher',
	'missileturret',
	'thruster',
]);

export class MapExtractor implements XmlExtractor<SaveMap> {
	/** The key of the extracted data in the save's data. */
	static readonly KEY = 'map';
	readonly key = MapExtractor.KEY;
	private readonly sectors: SaveSector[] = [];
	private readonly playerShips: ShipCounts = {};
	private readonly stations: StationNode[] = [];
	private readonly components: ComponentScope[] = [];
	/** ship component id -> its ship id (macro without _macro) */
	private readonly shipMacros = new Map<string, string>();
	/** ship component id -> its installed equipment, by component id */
	private readonly shipEquipment = new Map<string, ShipEquipment>();
	private openBuild: { build: PendingBuild; depth: number } | undefined;
	private finished = false;
	private readonly stack = new ElementStack<MapNode>((name, _path, attrs) => this.select(name, attrs));

	open(name: string, path: readonly string[], attrs: () => XmlAttributes): void {
		switch (name) {
			case 'component':
				this.openComponent(path, attrs);
				this.stack.open(name, path, attrs);
				break;
			case 'build': {
				const list = path[path.length - 2];
				if (path[path.length - 3] !== 'buildtasks' || (list !== 'inprogress' && list !== 'queue')) {
					break;
				}
				const station = this.stack.nearest((n) => n.kind === 'station')?.value as StationNode | undefined;
				if (!station) {
					break;
				}
				const a = attrs();
				const state: SaveBuildState = list === 'inprogress' ? 'building' : 'waiting';
				if (a['type'] === 'buildship' && a['component']) {
					station.builds.push({ type: 'buildship', state, component: a['component'] });
				} else if (a['type'] === 'expand') {
					const build: PendingBuild = { type: 'expand', state, modules: [] };
					station.builds.push(build);
					this.openBuild = { build, depth: path.length };
				}
				break;
			}
			case 'position': {
				if (path[path.length - 2] !== 'offset') {
					break;
				}
				const owner = this.ancestor(path, 2);
				if (owner?.kind === 'station' || owner?.kind === 'zone') {
					const a = attrs();
					owner.x = SavePosition.num(a['x']);
					owner.z = SavePosition.num(a['z']);
				}
				break;
			}
			case 'offset': {
				const owner = this.ancestor(path, 1);
				if (owner?.kind === 'zone' && attrs()['default'] === '1') {
					owner.isDefault = true;
				}
				break;
			}
			case 'production': {
				const owner = this.ancestor(path, 1);
				if (owner?.kind === 'station') {
					const product = attrs()['originalproduct'];
					if (product !== undefined) {
						owner.station.product = product;
					}
				}
				break;
			}
			case 'entry': {
				if (path[path.length - 2] === 'sequence' && path[path.length - 3] === 'build') {
					if (this.openBuild?.build.type === 'expand') {
						const macro = attrs()['macro'];
						if (macro) {
							this.openBuild.build.modules!.push(MacroId.of(macro));
						}
					}
					break;
				}
				if (path[path.length - 2] !== 'sequence' || path[path.length - 3] !== 'construction') {
					break;
				}
				const owner = this.ancestor(path, 3);
				if (owner?.kind === 'station') {
					owner.details.addModule(attrs()['macro']);
				}
				break;
			}
			case 'trade': {
				// component/trade/offers/<group>/trade: the station's own offers, not those in ship orders
				if (path[path.length - 3] !== 'offers' || path[path.length - 4] !== 'trade') {
					break;
				}
				const owner = this.ancestor(path, 4);
				if (owner?.kind === 'station') {
					owner.details.addOffer(attrs());
				}
				break;
			}
			case 'restrictions': {
				if (path[path.length - 2] !== 'trade' || path[path.length - 4] !== 'offers') {
					break;
				}
				const owner = this.ancestor(path, 5);
				if (owner?.kind === 'station') {
					owner.details.restrict(attrs());
				}
				break;
			}
			case 'workforce': {
				if (path[path.length - 2] !== 'workforces') {
					break;
				}
				const owner = this.ancestor(path, 2);
				if (owner?.kind === 'station') {
					owner.details.addWorkforce(attrs());
				}
				break;
			}
		}
	}

	close(name: string, path: readonly string[]): void {
		if (name === 'component') {
			if (this.components[this.components.length - 1]?.depth === path.length) {
				this.components.pop();
			}
			this.stack.close(name, path);
		} else if (name === 'build' && this.openBuild?.depth === path.length) {
			this.openBuild = undefined;
		} else if (path.length === 1) {
			this.finished = true;
		}
	}

	done(): boolean {
		return this.finished;
	}

	result(): SaveMap {
		const stations: SaveStation[] = [];
		for (const node of this.stations) {
			const station = this.finishStation(node);
			if (station) {
				stations.push(station);
			}
		}
		return {
			sectors: this.sectors,
			stations,
			playerShips: this.playerShips,
		};
	}

	/** Tracks ship components (with their installed equipment) and equipment nested inside them. */
	private openComponent(path: readonly string[], attrs: () => XmlAttributes): void {
		const a = attrs();
		const cls = a['class'] ?? '';
		if (cls.startsWith('ship_')) {
			const ship: ShipEquipment = { id: a['id'] ?? '', equipment: [] };
			const macro = a['macro'];
			if (macro) {
				ship.macro = MacroId.of(macro);
				if (ship.id) {
					this.shipMacros.set(ship.id, ship.macro);
				}
			}
			if (a['thruster']) {
				ship.equipment.push(MacroId.of(a['thruster']));
			}
			this.components.push({ depth: path.length, ship });
			if (ship.id) {
				this.shipEquipment.set(ship.id, ship);
			}
			return;
		}
		let parent: ShipEquipment | undefined;
		for (let i = this.components.length - 1; i >= 0; i--) {
			if (this.components[i].ship) {
				parent = this.components[i].ship;
				break;
			}
		}
		if (parent && EQUIPMENT_CLASSES.has(cls) && a['macro']) {
			parent.equipment.push(MacroId.of(a['macro']));
		}
		this.components.push({ depth: path.length });
	}

	/** the node a `component` element opens, if it is one this extractor tracks */
	private select(name: string, attrs: () => XmlAttributes): MapNode | undefined {
		if (name !== 'component') {
			return undefined;
		}
		const a = attrs();
		const cls = a['class'];
		if (cls === 'zone') {
			return { kind: 'zone', macro: a['macro'] ?? '', isDefault: false, x: 0, z: 0 };
		}
		if (cls === 'sector') {
			const sector: SaveSector = {
				id: MacroId.of(a['macro'] ?? ''),
				owner: a['owner'] ?? '',
				contested: a['contested'] === '1',
				known: a['knownto'] === 'player',
			};
			this.sectors.push(sector);
			return { kind: 'sector', sector };
		}
		const size = cls === undefined ? undefined : SHIP_CLASSES[cls];
		if (cls !== 'station' && cls !== 'buildstorage' && size === undefined) {
			return undefined;
		}
		const sectorEntry = this.stack.nearest((n) => n.kind === 'sector');
		if (!sectorEntry) {
			return undefined;
		}
		const sectorId = (sectorEntry.value as SectorNode).sector.id;
		if (size !== undefined) {
			if (a['owner'] === 'player') {
				(this.playerShips[sectorId] ??= [0, 0, 0, 0, 0])[size]++;
			}
			return { kind: 'ship' };
		}
		const zone = this.stack.nearest((n) => n.kind === 'zone')?.value as ZoneNode | undefined;
		const node: StationNode = {
			kind: 'station',
			station: MapExtractor.createStation(a, sectorId),
			zone,
			x: 0,
			z: 0,
			details: new StationDetails(a['id']),
			builds: [],
		};
		this.stations.push(node);
		return node;
	}

	/** the open component that is `up` levels above the current element */
	private ancestor(path: readonly string[], up: number): MapNode | undefined {
		return this.stack.nearest((_n, depth) => depth === path.length - up)?.value;
	}

	private finishStation(node: StationNode): SaveStation | undefined {
		const { station, zone } = node;
		let x = node.x;
		let z = node.z;
		if (zone?.isDefault) {
			station.zone = MacroId.of(zone.macro);
		} else if (zone) {
			x += zone.x;
			z += zone.z;
		}
		station.x = SavePosition.km(x);
		station.z = SavePosition.km(z);
		node.details.applyTo(station);
		const builds = this.resolveBuilds(node.builds);
		if (builds.length) {
			station.builds = builds;
		}
		// an empty build storage is a build plot or leftover without offers or build orders: not a station
		if (station.macro.startsWith('buildstorage') && !station.offers?.length && !station.builds?.length) {
			return undefined;
		}
		return station;
	}

	/** Turns pending builds into the ship and module builds with their resolved ship macro and equipment. */
	private resolveBuilds(pending: readonly PendingBuild[]): SaveBuildOrder[] {
		const result: SaveBuildOrder[] = [];
		for (const build of pending) {
			if (build.type === 'buildship') {
				const macro = build.component ? this.shipMacros.get(build.component) : undefined;
				if (!macro) {
					continue;
				}
				const equipment = build.component ? this.shipEquipment.get(build.component)?.equipment : undefined;
				const order: SaveBuildOrder = { type: 'buildship', state: build.state, macro };
				if (equipment?.length) {
					order.equipment = [...equipment].sort();
				}
				result.push(order);
			} else if (build.type === 'expand' && build.modules?.length) {
				result.push({ type: 'expand', state: build.state, modules: build.modules });
			}
		}
		return result;
	}

	private static createStation(a: XmlAttributes, sectorId: string): SaveStation {
		const station: SaveStation = {
			code: a['code'] ?? '',
			macro: MacroId.of(a['macro'] ?? ''),
			owner: a['owner'] ?? '',
			sector: sectorId,
			x: 0,
			z: 0,
			known: a['knownto'] === 'player',
			modules: [],
		};
		if (a['state'] === 'construction' || a['state'] === 'wreck') {
			station.state = a['state'];
		}
		if (a['name'] !== undefined) {
			station.name = a['name'];
		}
		if (a['basename'] !== undefined) {
			station.basename = a['basename'];
		}
		if (a['nameindex'] !== undefined) {
			station.nameIndex = SavePosition.num(a['nameindex']);
		}
		return station;
	}
}
