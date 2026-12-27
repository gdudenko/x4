import type { SaveBuildOrder, SaveStation } from '../savegame/map/save-map-model';
import { MacroId } from '../core/macro-id';
import { EquipmentService } from '../shared/services/equipment.service';
import { ModuleService } from '../shared/services/module.service';
import type { Production, StationModule } from '../shared/services/model/model';
import { ShipService } from '../shared/services/ship.service';
import { Size } from '../shared/services/data/size-data';
import { WareService } from '../shared/services/ware.service';

/** A ware the current build orders need, and how much of it per hour at full build speed. */
export interface ConstructionFlow {
	ware: string;
	built: number;
}

type Bay = 'sm' | 'l' | 'xl';

/** Wares and build time of one build order (without the per-hour rate). */
export interface BuildRecipe {
	/** ware id -> amount */
	wares: Map<string, number>;
	/** build time in seconds; 0 when the order has no recipe */
	time: number;
}

/**
 * Works out the wares the ship and station module builds of a save need, from the game data. A ship build uses the
 * hull recipe of the ship and the recipes of its installed equipment; a station module build uses the recipes of
 * the modules in its sequence. Unknown ships, modules and equipment are skipped.
 */
export class ConstructionFlowCalculator {
	private readonly modulesByMacro = new Map<string, StationModule>();

	constructor(
		private readonly wares: WareService,
		private readonly modules: ModuleService,
		private readonly ships: ShipService,
		private readonly equipment: EquipmentService
	) {
		for (const module of modules.getEntities()) {
			this.modulesByMacro.set(MacroId.of(module.macro), module);
		}
	}

	/** The ware recipe and build time of one order; empty for an order whose items are unknown. */
	recipe(order: SaveBuildOrder): BuildRecipe {
		const result: BuildRecipe = { wares: new Map(), time: 0 };
		if (order.type === 'buildship') {
			const ship = this.ships.getEntity(order.macro);
			if (!ship) {
				return result;
			}
			const race = ship.race?.id;
			const hull = ConstructionFlowCalculator.production(ship.production, race);
			if (!hull) {
				return result;
			}
			ConstructionFlowCalculator.add(result.wares, hull, 1);
			result.time += hull.time;
			for (const id of order.equipment ?? []) {
				const item = this.equipment.getEntity(id);
				const production = ConstructionFlowCalculator.production(item?.production, race);
				if (production) {
					ConstructionFlowCalculator.add(result.wares, production, 1);
				}
			}
			return result;
		}
		for (const macro of order.modules) {
			const module = this.modulesByMacro.get(macro);
			const production = module && ConstructionFlowCalculator.production(module.production, module.makerRace?.id);
			if (production) {
				ConstructionFlowCalculator.add(result.wares, production, 1);
				result.time += production.time;
			}
		}
		return result;
	}

	/**
	 * Hourly construction demand of one station at full build speed, averaged over the orders in its queue. A
	 * shipyard's bay count limits how many ship orders run in parallel; station module builds use one build line.
	 */
	flows(station: SaveStation): ConstructionFlow[] {
		const orders = station.builds ?? [];
		if (!orders.length) {
			return [];
		}
		const total = new Map<string, number>();
		const ships = new Map<Bay, BuildRecipe[]>();
		let expandWares: Map<string, number> | undefined;
		let expandTime = 0;
		for (const order of orders) {
			const recipe = this.recipe(order);
			if (!recipe.wares.size && !(recipe.time > 0)) {
				continue;
			}
			if (order.type === 'buildship') {
				const ship = this.ships.getEntity(order.macro);
				const bay = ConstructionFlowCalculator.bayOf(ship?.size);
				const list = ships.get(bay) ?? [];
				list.push(recipe);
				ships.set(bay, list);
			} else {
				expandWares ??= new Map();
				for (const [ware, amount] of recipe.wares) {
					expandWares.set(ware, (expandWares.get(ware) ?? 0) + amount);
				}
				expandTime += recipe.time;
			}
		}
		const bays = ConstructionFlowCalculator.bays(station);
		for (const [bay, recipes] of ships) {
			const totalTime = recipes.reduce((sum, x) => sum + x.time, 0);
			if (!(totalTime > 0)) {
				continue;
			}
			const parallel = Math.max(1, Math.min(bays[bay], recipes.length));
			for (const recipe of recipes) {
				for (const [ware, amount] of recipe.wares) {
					total.set(ware, (total.get(ware) ?? 0) + (amount * parallel * 3600) / totalTime);
				}
			}
		}
		if (expandWares && expandTime > 0) {
			for (const [ware, amount] of expandWares) {
				total.set(ware, (total.get(ware) ?? 0) + (amount * 3600) / expandTime);
			}
		}
		return [...total].filter(([, amount]) => amount > 0).map(([ware, built]) => ({ ware, built }));
	}

	/**
	 * Hourly construction consumption measured between two saves of the same profile: orders that were in the earlier
	 * save and are gone from the later one (completed between them) count their whole recipe, divided by the time
	 * between the saves. By station code.
	 */
	observed(
		current: readonly SaveStation[],
		previous: readonly SaveStation[],
		deltaSeconds: number
	): Map<string, Map<string, number>> {
		const result = new Map<string, Map<string, number>>();
		if (!(deltaSeconds > 0)) {
			return result;
		}
		const now = new Map(current.map((x) => [x.code, x]));
		const hours = deltaSeconds / 3600;
		const currentCounts = new Map<string, Map<string, number>>();
		for (const station of current) {
			currentCounts.set(station.code, ConstructionFlowCalculator.signatures(station.builds ?? []));
		}
		const previousCounts = new Map<string, Map<string, number>>();
		for (const station of previous) {
			previousCounts.set(station.code, ConstructionFlowCalculator.signatures(station.builds ?? []));
		}
		for (const station of previous) {
			if (!now.has(station.code)) {
				continue;
			}
			const was = previousCounts.get(station.code)!;
			const is = currentCounts.get(station.code) ?? new Map<string, number>();
			const bySignature = new Map<string, SaveBuildOrder>();
			for (const order of station.builds ?? []) {
				bySignature.set(ConstructionFlowCalculator.signature(order), order);
			}
			for (const [signature, count] of was) {
				const done = count - (is.get(signature) ?? 0);
				if (done <= 0) {
					continue;
				}
				const order = bySignature.get(signature);
				if (!order) {
					continue;
				}
				const recipe = this.recipe(order);
				const target = result.get(station.code) ?? new Map<string, number>();
				for (const [ware, amount] of recipe.wares) {
					target.set(ware, (target.get(ware) ?? 0) + (amount * done) / hours);
				}
				if (target.size) {
					result.set(station.code, target);
				}
			}
		}
		return result;
	}

	/** A stable key of an order's recipe ingredients (ignores save-specific component ids). */
	static signature(order: SaveBuildOrder): string {
		return order.type === 'buildship'
			? `buildship|${order.macro}|${(order.equipment ?? []).join(',')}`
			: `expand|${order.modules.join(',')}`;
	}

	private static signatures(orders: readonly SaveBuildOrder[]): Map<string, number> {
		const result = new Map<string, number>();
		for (const order of orders) {
			const key = ConstructionFlowCalculator.signature(order);
			result.set(key, (result.get(key) ?? 0) + 1);
		}
		return result;
	}

	/** The production recipe for a race: its own method when it has one, else the default one. */
	private static production(productions: readonly Production[] | undefined, race?: string): Production | undefined {
		if (!productions?.length) {
			return undefined;
		}
		const byMethod = (method: string) => productions.find((x) => x.method === method);
		return (race ? byMethod(race) : undefined) ?? byMethod('default') ?? productions[0];
	}

	private static add(target: Map<string, number>, production: Production, units: number): void {
		const cycles = units / Math.max(production.amount || 1, 1);
		for (const item of production.wares) {
			target.set(item.ware, (target.get(item.ware) ?? 0) + item.amount * cycles);
		}
	}

	private static bayOf(size: string | undefined): Bay {
		switch (size) {
			case Size.large:
				return 'l';
			case Size.extralarge:
				return 'xl';
			default:
				return 'sm';
		}
	}

	/** Ship fabrication bays of a station by size class; one when the station's modules are not known. */
	private static bays(station: SaveStation): Record<Bay, number> {
		const result: Record<Bay, number> = { sm: 0, l: 0, xl: 0 };
		station.modules.forEach((id, i) => {
			const match = /^buildmodule_.*_ships_(xl|l|m|s)(?:_|$)/.exec(id.toLowerCase());
			if (!match) {
				return;
			}
			const count = station.moduleCounts?.[i] ?? 1;
			const bay: Bay = match[1] === 'xl' ? 'xl' : match[1] === 'l' ? 'l' : 'sm';
			result[bay] += count;
		});
		return {
			sm: result.sm || 1,
			// an XL bay can build L ships too
			l: result.l || result.xl || 1,
			xl: result.xl || 1,
		};
	}
}
