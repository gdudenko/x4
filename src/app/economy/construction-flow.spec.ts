import { describe, expect, it } from 'vitest';
import { ShipService } from '../shared/services/ship.service';
import { EquipmentService } from '../shared/services/equipment.service';
import { EconomyTesting } from './economy-testing';
import { ConstructionFlowCalculator } from './construction-flow';
import type { SaveStation } from '../savegame/map/save-map-model';

function calculator() {
	return new ConstructionFlowCalculator(
		EconomyTesting.wares,
		EconomyTesting.modules,
		new ShipService(),
		new EquipmentService()
	);
}

function station(extra: Partial<SaveStation> = {}): SaveStation {
	return EconomyTesting.station('S', 'a', { builds: [], ...extra });
}

const DESTROYER = 'ship_par_l_destroyer_02_a';
const L_BAY = 'buildmodule_gen_ships_l';

describe('ConstructionFlowCalculator', () => {
	it('uses the hull recipe of a ship order and its build time', () => {
		const flows = calculator().flows(
			station({ builds: [{ type: 'buildship', state: 'waiting', macro: DESTROYER }] })
		);
		const byWare = new Map(flows.map((x) => [x.ware, x.built]));
		// production of the destroyer: 7649 energy cells and 11126 hull parts in 276 seconds
		expect(byWare.get('energycells')).toBeCloseTo((7649 * 3600) / 276);
		expect(byWare.get('hullparts')).toBeCloseTo((11126 * 3600) / 276);
	});

	it('adds the recipes of the installed equipment, keeping duplicates', () => {
		const flows = calculator().flows(
			station({
				builds: [
					{
						type: 'buildship',
						state: 'waiting',
						macro: DESTROYER,
						equipment: ['weapon_par_l_destroyer_01_mk1', 'weapon_par_l_destroyer_01_mk1'],
					},
				],
			})
		);
		const byWare = new Map(flows.map((x) => [x.ware, x.built]));
		// two weapons need 2 * 284 weapon components in the same 276 seconds
		expect(byWare.get('weaponcomponents')).toBeCloseTo((2 * 284 * 3600) / 276);
	});

	it('limits a shipyard queue by its fabrication bays and averages over the queue', () => {
		const order = { type: 'buildship', state: 'waiting', macro: DESTROYER } as const;
		const one = calculator().flows(station({ builds: [order] }));
		const twoOrders = calculator().flows(
			station({ modules: [L_BAY], builds: [order, { ...order, state: 'building' }] })
		);
		const twoBays = calculator().flows(
			station({ modules: [L_BAY], moduleCounts: [2], builds: [order, { ...order, state: 'building' }] })
		);
		const get = (flows: typeof one) => flows.find((x) => x.ware === 'hullparts')!.built;
		// one bay over two orders runs them one after the other: the same average rate as one order
		expect(get(twoOrders)).toBeCloseTo(get(one));
		// two bays build both at once: twice the rate
		expect(get(twoBays)).toBeCloseTo(get(one) * 2);
	});

	it('uses the module recipes of station expansions', () => {
		const flows = calculator().flows(
			station({
				builds: [{ type: 'expand', state: 'building', modules: ['prod_gen_hullparts'] }],
			})
		);
		const hull = EconomyTesting.modules.getEntities().find((x) => x.macro === 'prod_gen_hullparts_macro')!;
		const recipe = hull.production[0];
		for (const item of recipe.wares) {
			const flow = flows.find((x) => x.ware === item.ware);
			expect(flow?.built, item.ware).toBeCloseTo((item.amount * 3600) / recipe.time);
		}
	});

	it('measures completed orders between two saves per hour', () => {
		const order = { type: 'buildship', state: 'waiting', macro: DESTROYER } as const;
		const previous = station({ code: 'S1', builds: [order, { ...order, state: 'building' }] });
		const current = station({ code: 'S1', builds: [order] });
		const flows = calculator().observed([current], [previous], 1800);
		// one completed destroyer in half an hour
		expect(flows.get('S1')?.get('hullparts')).toBeCloseTo((11126 * 2));
		expect(flows.get('S1')?.get('energycells')).toBeCloseTo((7649 * 2));
	});
});
